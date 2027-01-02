/* Бой за высоту: взвод людей (втрое больше) держит траншеи на холме, штурмовые группы роботов идут с дальних холмов.
   Обнаружение (взгляд, свет, дым, лес, шум), отделения и группы с доктриной, санитары, расчёты «Корд» и миномётов,
   тройка игрока с командами, дымовые завесы, лазеры, осветительные ракеты, урон по деталям. */
(function () {
'use strict';
const SS = window.SS;
if (!SS) return;
const { THREE, V3, scene, camera, terrainH, terrainG, PITS, S, P, AIM, HOOK, LRF, COND, RIFLES, TUR, STATS, SHAKE, HM, clamp, lerp, gauss } = SS;
const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const W_ = (id) => RIFLES.find((r) => r.id === id);
const WIDX = (id) => RIFLES.findIndex((r) => r.id === id);
const rnd = (a, b) => a + Math.random() * (b - a);
const pickR = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SHD = !!SS.shadows;
const BATTLE_MAP = SS.MAPM === 'battle';
const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _a = new V3(), _b = new V3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const smoothS = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/* ================= геометрия ================= */
function BX(w, h, d, x, y, z, c, rx, ry, rz) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return [g, c]; }
function CY(r1, r2, h, x, y, z, c, rx, ry, rz, seg) { const g = new THREE.CylinderGeometry(r1, r2, h, seg || 8); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return [g, c]; }
function HS(r, x, y, z, c, sx, sy, sz) { const g = new THREE.SphereGeometry(r, 9, 5, 0, TAU, 0, Math.PI / 2); g.scale(sx || 1, sy || 1, sz || 1); g.translate(x, y, z); return [g, c]; }
function merge(items, ao) {
  let n = 0;
  const gs = items.map(([g, c]) => { const ng = g.index ? g.toNonIndexed() : g; n += ng.attributes.position.count; return [ng, c]; });
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n);
  const cc = new THREE.Color(); let o = 0;
  for (let k = 0; k < gs.length; k++) {
    const [g, c] = gs[k], cnt = g.attributes.position.count, id = items[k][2] != null ? items[k][2] : MATID.get(c) || 0;
    pos.set(g.attributes.position.array, o * 3);
    cc.setHex(c);
    for (let i = 0; i < cnt; i++) { col[(o + i) * 3] = cc.r; col[(o + i) * 3 + 1] = cc.g; col[(o + i) * 3 + 2] = cc.b; mat[o + i] = id; }
    o += cnt;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  if (ao) bakeAO(geo, ao);
  return geo;
}
// запечённое затенение (AO) по вершинам: низ стен у земли темнее, нижние грани (свесы крыши, потолки) — в тени
function bakeAO(geo, h) {
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = geo.attributes.color.array;
  let y0 = Infinity; for (let i = 1; i < P.length; i += 3) y0 = Math.min(y0, P[i]);
  for (let i = 0; i < P.length / 3; i++) {
    const y = P[i * 3 + 1] - y0, t = clamp(y / (h > 1 ? h : 2.2), 0, 1);
    let f = 0.64 + 0.36 * t * t * (3 - 2 * t);
    if (N[i * 3 + 1] < -0.5) f *= 0.68;
    C[i * 3] *= f; C[i * 3 + 1] *= f; C[i * 3 + 2] *= f;
  }
}
// контактные тени на земле у построек: мягкий прямоугольник по рельефу, все — одним мешем
const AOD = [];
const aoTex = (() => { const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = Math.abs(i + 0.5 - S / 2) / (S / 2), v = Math.abs(j + 0.5 - S / 2) / (S / 2); const d = Math.max(0, Math.hypot(Math.max(0, u - 0.55), Math.max(0, v - 0.55)) / 0.45); const a = (1 - Math.min(1, d)); im.data[(j * S + i) * 4 + 3] = Math.round(255 * a * a * 0.62); }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); return t; })();
function aoDecal(x, z, w, d, yaw, pad) {
  pad = pad == null ? 1.6 : pad; const W = w + pad * 2, D = d + pad * 2, nx = Math.max(2, Math.ceil(W / 1.5)), nz = Math.max(2, Math.ceil(D / 1.5));
  const cu = Math.cos(yaw), su = Math.sin(yaw), pos = [], uv = [], idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const lx = -W / 2 + W * i / nx, lz = -D / 2 + D * j / nz; const wx = x + lx * cu + lz * su, wz = z - lx * su + lz * cu; pos.push(wx, terrainH(wx, wz) + 0.06, wz); uv.push(i / nx, j / nz); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, e = c + 1; idx.push(a, c, b, b, c, e); }
  AOD.push({ pos, uv, idx });
}
function buildAODecals() {
  if (!AOD.length) return; let nv = 0; const P = [], U = [], I = [];
  for (const g of AOD) { for (const k of g.idx) I.push(k + nv); P.push(...g.pos); U.push(...g.uv); nv += g.pos.length / 3; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setIndex(I); geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: aoTex, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.renderOrder = 1; m.matrixAutoUpdate = false; m.frustumCulled = false; fieldGroup.add(m);
}
// «Высокое» качество: попиксельное освещение (Фонг) для построек, бойцов и техники — фонари, вспышки и ракеты освещают честно
const LIT = (o, sp) => (S.quality === 'high' ? new THREE.MeshPhongMaterial(Object.assign({ specular: sp || 0x141414, shininess: sp ? 22 : 8 }, o)) : new THREE.MeshLambertMaterial(o));
const lamV = SS.matPatch(LIT({ vertexColors: true }));
// материал детали по её цвету: 1 ткань-камуфляж, 2 кожа, 3 металл, 4 дерево оружия, 5 кордура, 6 штукатурка,
// 7 доски, 9 шифер, 10 камень, 11 крашеный металл/пластик (узоры — SS.matPatch)
const MATID = new Map();
[[1, [0x5d6b40, 0x4c5834, 0x6b6a4a, 0x5f5e42, 0x3e4a2c, 0x4b5534, 0x6e7a4c, 0x3b4128, 0x7d7a55, 0x55603b, 0x55603c, 0x4e5937]],
 [2, [0xc79c7a, 0xb8896a, 0x9a6f55, 0xbd9070]],
 [3, [0x1c1d1c, 0x252625, 0x2a2a2a, 0x161616, 0x141414, 0x1a1a1a, 0x111111, 0x222222, 0x1f201f, 0x161816, 0x2a2a28, 0x1c1c1c, 0x262626, 0x1f1f1f, 0x262a24]],
 [4, [0x5a3424, 0x3a2a20, 0x2b2522, 0x4a2e22, 0x6b4a30, 0x3a2a1c, 0x33251a]],
 [5, [0x3d4630, 0x4a5538, 0x56603f, 0x4a5236, 0x4b5233, 0x56603d, 0x2b2b25, 0x22221e, 0x3c4330, 0x4a5236, 0x2f2e29, 0x2a2622, 0x161412]],
 [7, [0x6b5238, 0x4f3c29, 0x4a3a28]],
 [9, [0x5d3a2c, 0x6f6f6a, 0x55301f]],
 [10, [0x6b6458, 0x7a6e62, 0x7d7464, 0x8a8478]],
 [6, [0xb3a690, 0xd8d0bc]],
 [11, [0x4d5733, 0x6b6a4f, 0x4a5232, 0x39402a, 0x2f3a2a, 0x252a24, 0x4b5636, 0x55633b, 0x3d4a2c, 0x2f3524, 0x7d858e, 0x474d55, 0xa6adb4, 0x24272c, 0x3a3a2a, 0x4d4c38]]].forEach(([id, l]) => l.forEach((c) => MATID.set(c, id)));

/* ================= высота: траншеи, гнёзда, миномёты ================= */
const HILL = { cz: 40 };
const arcPt = (r, th) => [r * Math.sin(th) / 0.85, HILL.cz - r * Math.cos(th)];
const PH = 1.15;
// крыши домов и сараев: внутри осколки миномётных мин почти не достают
const ROOFS = [];
function indoorAt(p) { for (const r of ROOFS) { const dx = p.x - r.x, dz = p.z - r.z; if (dx * dx + dz * dz > r.R2) continue; const lx = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw), lz = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw); if (Math.abs(lx) < r.hw && Math.abs(lz) < r.hd) return true; } return false; }
const fieldGroup = new THREE.Group(); fieldGroup.visible = false; scene.add(fieldGroup);
const parapets = [], slots = { front: [], rear: [] }, nests = [], mortars = [];
const bagTex = (function () {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#a8977a'; x.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 2) { x.fillStyle = 'rgba(60,45,25,.12)'; x.fillRect(i, 0, 1, 64); x.fillRect(0, i, 64, 1); }
  for (let i = 0; i < 160; i++) { x.fillStyle = Math.random() < 0.5 ? 'rgba(40,30,15,.18)' : 'rgba(255,245,220,.12)'; x.fillRect(Math.random() * 64, Math.random() * 64, 2 + Math.random() * 3, 1 + Math.random() * 2); }
  const g = x.createRadialGradient(32, 32, 10, 32, 32, 46); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,20,10,.45)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = 'rgba(50,35,20,.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(4, 8); x.lineTo(60, 8); x.stroke();
  return new THREE.CanvasTexture(c);
})();
const bagMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.2, 0.34), new THREE.MeshLambertMaterial({ color: 0xe8e0d0, map: bagTex }), 4400);
bagMesh.count = 0; bagMesh.frustumCulled = false; bagMesh.castShadow = SHD; bagMesh.receiveShadow = SHD; fieldGroup.add(bagMesh);
let nBags = 0;
const dummy = new THREE.Object3D();
const _bc = new THREE.Color();
function bag(x, y, z, yaw) { if (nBags >= 4400) return; dummy.position.set(x, y, z); dummy.rotation.set(0, yaw + gauss() * 0.08, gauss() * 0.03); dummy.scale.set(1 + gauss() * 0.05, 1 + gauss() * 0.08, 1); dummy.updateMatrix(); bagMesh.setMatrixAt(nBags, dummy.matrix); const k = 0.82 + Math.random() * 0.2; _bc.setRGB(k, k * (0.97 + Math.random() * 0.05), k * (0.92 + Math.random() * 0.08)); nBags++; }
// процедурная текстура земли: комья, трещины, следы лопаты
function earthTex(base, seed) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  let r = seed || 1; const R = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  for (let i = 0; i < 900; i++) { const v = Math.floor(R() * 60 - 30); x.fillStyle = 'rgba(' + (v > 0 ? '255,240,210,' + v / 300 : '20,12,6,' + -v / 160) + ')'; const s = 1 + R() * 4; x.fillRect(R() * 128, R() * 128, s, s * (0.5 + R())); }
  x.strokeStyle = 'rgba(25,16,8,.35)'; x.lineWidth = 1;
  for (let i = 0; i < 14; i++) { x.beginPath(); let px = R() * 128, py = R() * 128; x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += R() * 16 - 8; py += R() * 10; x.lineTo(px, py); } x.stroke(); }
  for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(70,90,40,' + (0.25 + R() * 0.3) + ')'; x.fillRect(R() * 128, R() * 30, 1, 2 + R() * 5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
const kordGeo = merge([BX(0.12, 0.16, 0.9, 0, 0, -0.2, 0x262a24), CY(0.03, 0.03, 1.1, 0, 0.02, -1.1, 0x161816, Math.PI / 2), BX(0.06, 0.06, 0.12, 0, 0.02, -1.66, 0x161816), BX(0.16, 0.18, 0.2, 0.14, -0.06, -0.15, 0x3d4a2c),
  BX(0.04, 0.12, 0.04, 0, 0.12, -0.05, 0x111111), BX(0.3, 0.04, 0.04, 0, -0.05, 0.32, 0x222222)]);
const tripodGeo = merge([BX(0.08, 0.5, 0.08, 0, 0.75, 0, 0x222622), BX(0.05, 0.9, 0.05, -0.4, 0.4, 0.3, 0x222622, 0.4, 0, -0.45), BX(0.05, 0.9, 0.05, 0.4, 0.4, 0.3, 0x222622, 0.4, 0, 0.45), BX(0.05, 0.9, 0.05, 0, 0.4, -0.45, 0x222622, -0.5)]);
const mortarGeo = merge([CY(0.045, 0.045, 1.25, 0, 0.55, 0, 0x2f3a2a, 0.6), BX(0.5, 0.05, 0.5, 0, 0.03, 0.32, 0x252a24), BX(0.03, 0.7, 0.03, -0.18, 0.33, -0.25, 0x252a24, 0.3, 0, -0.3), BX(0.03, 0.7, 0.03, 0.18, 0.33, -0.25, 0x252a24, 0.3, 0, 0.3)]);
let CAMPFIRE = null;
const crates = [];
const drops = [];
const dropGeoH = merge([BX(0.06, 0.08, 0.75, 0, 0.05, 0, 0x1d1e1c), BX(0.04, 0.12, 0.05, 0, 0.0, 0.12, 0x3a2a22), BX(0.05, 0.07, 0.22, 0, 0.04, 0.34, 0x3a2a22)]);
const dropGeoR = merge([BX(0.12, 0.13, 0.95, 0, 0.07, 0, 0x30353c), BX(0.05, 0.05, 0.3, 0, 0.1, -0.55, 0x16181c), BX(0.06, 0.16, 0.08, 0, 0.0, 0.2, 0x5a6068)]);
const DROPW = { assault: 'rr', heavy: 'rmg', scout: 'rsn', rocket: 'rrk', mortar: 'rr', mg: 'pkm', sniper: 'svd', rpg: 'rpg' };
function addDrop(u) {
  const id = DROPW[u.cls] || 'ak', bot = isBot(u);
  const m = new THREE.Mesh(bot ? dropGeoR : dropGeoH, lamV);
  const x = u.pos.x + gauss() * 0.6, z = u.pos.z + gauss() * 0.6;
  m.position.set(x, terrainH(x, z) + 0.04, z); m.rotation.set(0, Math.random() * TAU, Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1) * 0.95); scene.add(m);
  drops.push({ id, pos: new V3(x, terrainH(x, z), z), mesh: m });
  if (drops.length > 40) scene.remove(drops.shift().mesh);
}
function nearDrop() { if (!B.active || !PL.alive) return null; let b = null, bd = 2.4; for (const d of drops) { const dd = Math.hypot(d.pos.x - P.x, d.pos.z - P.z); if (dd < bd) { bd = dd; b = d; } } return b; }
function pickDrop(d) {
  const i = WIDX(d.id), r = RIFLES[i], t = TUR[r.id]; if (i < 0) return;
  scene.remove(d.mesh); drops.splice(drops.indexOf(d), 1);
  if (B.loadout.indexOf(i) >= 0) {
    if (r.type === 'rocket') t.reserve = (t.reserve || 0) + 2; else if (t.mags != null) t.mags += 2; else t.ammo = r.mag;
    feed('Подобраны патроны к ' + r.name, 'me'); SS.updateWeaponUI(); return;
  }
  if (B.loadout.length >= 4) {
    const cur = B.loadout.indexOf(S.rifle), out = cur >= 0 ? cur : B.loadout.length - 1, old = RIFLES[B.loadout[out]];
    if (old) { const m = new THREE.Mesh(old.org === 'BOT' ? dropGeoR : dropGeoH, lamV); m.position.set(P.x + 0.6, terrainH(P.x + 0.6, P.z) + 0.04, P.z); m.rotation.z = 1.5; scene.add(m); drops.push({ id: old.id, pos: new V3(P.x + 0.6, terrainH(P.x + 0.6, P.z), P.z), mesh: m }); }
    B.loadout[out] = i;
  } else B.loadout.push(i);
  t.ammo = r.mag;
  if (r.type === 'rocket') t.reserve = Math.max(t.reserve || 0, 2); else if (r.org === 'BOT') t.mags = null; else t.mags = 2;
  SS.selectRifle(i);
  feed('Подобрано: ' + r.name, 'me');
}
const crateGeo = merge([BX(0.8, 0.42, 0.5, 0, 0.22, 0, 0x4a5232), BX(0.84, 0.05, 0.54, 0, 0.45, 0, 0x39402a), BX(0.5, 0.03, 0.02, 0, 0.3, 0.26, 0xc8b070), BX(0.02, 0.4, 0.02, -0.3, 0.22, 0.26, 0x2a2a22), BX(0.02, 0.4, 0.02, 0.3, 0.22, 0.26, 0x2a2a22)]);
function addCrate(x, z, yaw, dyn) {
  const m = new THREE.Mesh(crateGeo, lamV); const y = terrainH(x, z); m.position.set(x, y, z); m.rotation.y = yaw || 0; m.castShadow = SHD; (dyn ? scene : fieldGroup).add(m);
  const c = { pos: new V3(x, y, z), mesh: m, dyn: !!dyn }; crates.push(c); return c;
}
const tentGeo = merge([BX(3.4, 0.05, 2.1, 0, 0.76, 0.74, 0x55603c, 0.78), BX(3.4, 0.05, 2.1, 0, 0.76, -0.74, 0x4e5937, -0.78), BX(0.06, 1.5, 0.06, 1.6, 0.75, 0, 0x4a3a28), BX(0.06, 1.5, 0.06, -1.6, 0.75, 0, 0x4a3a28)]);
const logGeo = merge([CY(0.09, 0.09, 1.1, 0, 0.09, 0, 0x3a2a1c, 0, 0, Math.PI / 2), CY(0.09, 0.09, 1.1, 0, 0.12, 0, 0x33251a, 0, Math.PI / 2, Math.PI / 2), CY(0.2, 0.25, 0.08, 0, 0.03, 0, 0x2a2622)]);
if (BATTLE_MAP) (function buildHill() {
  const et = earthTex('#7a664a', 7); et.repeat.set(0.45, 0.45);
  const earthM = new THREE.MeshLambertMaterial({ color: 0xd8d0c0, map: et });
  const ft = earthTex('#4f4130', 13); ft.repeat.set(0.4, 0.8);
  const floorM = new THREE.MeshLambertMaterial({ color: 0xc8c0b0, map: ft });
  const postM = new THREE.MeshLambertMaterial({ color: 0x5f4a32 });
  const shape = new THREE.Shape();
  shape.moveTo(-1.3, -0.6); shape.lineTo(1.05, -0.6); shape.lineTo(0.35, PH); shape.lineTo(-0.5, PH); shape.lineTo(-1.3, -0.6);
  const L = 7.2;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false });
  geo.translate(0, 0, -L / 2); geo.rotateY(Math.PI / 2); geo.computeVertexNormals();
  const postGeo = new THREE.BoxGeometry(0.08, 1.15, 0.08);
  const floorGeo = new THREE.PlaneGeometry(L, 1.6);
  [['front', 150, 0.85], ['rear', 100, 0.95]].forEach(([name, r, span]) => {
    const n = Math.floor(2 * span * r / 7.5);
    for (let i = 0; i <= n; i++) {
      const th = -span + 2 * span * i / n + (i % 2 ? 0.004 : -0.004);
      const [cx, cz] = arcPt(r + (i % 2 ? 0.9 : -0.9), th);
      const ang = -th * 0.9;
      const gy = terrainH(cx, cz);
      const m = new THREE.Mesh(geo, earthM); m.position.set(cx, gy, cz); m.rotation.y = ang; m.castShadow = SHD; m.receiveShadow = SHD; fieldGroup.add(m);
      const u = new V3(Math.cos(ang), 0, -Math.sin(ang)), nn = new V3(Math.sin(ang), 0, Math.cos(ang));
      const pp = { c: new V3(cx, gy, cz), u, n: nn, L: L / 2, name, mn: [-L / 2, -0.6, -1.0], mx: [L / 2, PH + 0.12, 1.0] };
      parapets.push(pp);
      for (let x = -L / 2 + 0.35; x < L / 2 - 0.2; x += 0.6) bag(cx + u.x * x, gy + PH + 0.1, cz + u.z * x, ang);
      const fl = new THREE.Mesh(floorGeo, floorM); fl.rotation.set(-Math.PI / 2, 0, ang);
      const fx = cx + nn.x * 1.9, fz = cz + nn.z * 1.9; fl.position.set(fx, terrainH(fx, fz) + 0.04, fz); fl.receiveShadow = SHD; fieldGroup.add(fl);
      for (const x of [-3.4, -1.2, 1.2, 3.4]) { const p = new THREE.Mesh(postGeo, postM); p.position.set(cx + u.x * x + nn.x * 1.05, gy + 0.45, cz + u.z * x + nn.z * 1.05); fieldGroup.add(p); }
      [-2.4, 0, 2.4].forEach((s) => { const x = cx + u.x * s + nn.x * 1.85, z = cz + u.z * s + nn.z * 1.85; slots[name].push({ pos: new V3(x, terrainH(x, z), z), yaw: ang, pp, used: null, kind: name }); });
    }
  });
  // гнёзда «Корд»
  [-0.42, 0.42].forEach((th) => {
    const [x, z] = arcPt(132, th), gy = terrainH(x, z), yaw = -th * 0.9;
    for (let k = 0; k < 14; k++) { const a = -Math.PI * 0.85 + k / 13 * Math.PI * 1.7; const bx = x + Math.sin(a + yaw) * -1.7, bz = z - Math.cos(a + yaw) * 1.7; bag(bx, terrainH(bx, bz) + 0.1, bz, a + yaw + Math.PI / 2); bag(bx, terrainH(bx, bz) + 0.3, bz, a + yaw + Math.PI / 2); bag(bx, terrainH(bx, bz) + 0.5, bz, a + yaw + Math.PI / 2); }
    const tri = new THREE.Mesh(tripodGeo, lamV); tri.position.set(x, gy, z); tri.rotation.y = yaw; tri.castShadow = SHD; fieldGroup.add(tri);
    const piv = new THREE.Group(); piv.position.set(x, gy + 1.0, z); piv.rotation.order = 'YXZ'; piv.rotation.y = yaw; fieldGroup.add(piv);
    const gun = new THREE.Mesh(kordGeo, lamV); gun.castShadow = SHD; piv.add(gun);
    const n = { pos: new V3(x, gy, z), yaw, piv, crew: [], th };
    nests.push(n);
    parapets.push({ c: new V3(x - Math.sin(yaw) * 1.6, gy, z - Math.cos(yaw) * 1.6), u: new V3(Math.cos(yaw), 0, -Math.sin(yaw)), n: new V3(Math.sin(yaw), 0, Math.cos(yaw)), L: 1.6, name: 'nest', mn: [-1.6, -0.6, -0.3], mx: [1.6, 0.62, 0.3] });
  });
  // миномётные позиции за гребнем
  [[-34, 92], [34, 92], [-70, 100], [70, 100]].forEach(([x, z]) => {
    const gy = terrainH(x, z);
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; const bx = x + Math.cos(a) * 2.2, bz = z + Math.sin(a) * 2.2; bag(bx, terrainH(bx, bz) + 0.1, bz, a + Math.PI / 2); bag(bx, terrainH(bx, bz) + 0.3, bz, a + Math.PI / 2); }
    const mm = new THREE.Mesh(mortarGeo, lamV); mm.position.set(x, gy, z); mm.castShadow = SHD; fieldGroup.add(mm);
    mortars.push({ pos: new V3(x, gy, z), mesh: mm, crew: [], cool: rnd(8, 14), tgt: null, spread: 45, shots: 0, team: 'h', fixed: true });
  });
  // ящики с боеприпасами: лагерь и траншеи
  const nearX0 = (arr) => arr.reduce((a, q) => (Math.abs(q.pos.x) < Math.abs(a.pos.x) ? q : a), arr[0]);
  [slots.front, slots.rear].forEach((arr) => { const q = nearX0(arr); addCrate(q.pos.x + Math.cos(q.yaw) * 3.3, q.pos.z - Math.sin(q.yaw) * 3.3, q.yaw, false); });
  addCrate(6, 119, 0.3, false);
  nests.forEach((n) => addCrate(n.pos.x + Math.sin(n.yaw) * 2.6 + Math.cos(n.yaw) * 1.6, n.pos.z + Math.cos(n.yaw) * 2.6 - Math.sin(n.yaw) * 1.6, n.yaw, false));
  [slots.front, slots.rear].forEach((arr) => [-1, 1].forEach((sd) => { const q = arr.reduce((a, s) => (Math.abs(s.pos.x - sd * 95) < Math.abs(a.pos.x - sd * 95) ? s : a), arr[0]); addCrate(q.pos.x + Math.cos(q.yaw) * 1.2, q.pos.z - Math.sin(q.yaw) * 1.2, q.yaw, false); }));
  // лагерь за высотой: палатки и костёр
  CAMPFIRE = new V3(0, terrainH(0, 118), 118);
  const lg = new THREE.Mesh(logGeo, lamV); lg.position.copy(CAMPFIRE); fieldGroup.add(lg);
  [[-17, 110, 0.3], [17, 111, -0.3], [-12, 133, 0.1], [13, 132, -0.15], [0, 140, 0]].forEach(([x, z, r]) => { const t = new THREE.Mesh(tentGeo, lamV); t.position.set(x, terrainH(x, z), z); t.rotation.y = r; t.castShadow = SHD; t.receiveShadow = SHD; fieldGroup.add(t); });
  bagMesh.count = nBags; bagMesh.instanceMatrix.needsUpdate = true;
})();

/* ================= укрытия, леса, дым ================= */
const covers = [];
const VEH = [];          // техника (см. раздел «техника»)
const FOREST = SS.FORESTS || [];
const forestSpots = [];
const ROCKSP = { h: [], r: [] };   // места за валунами
if (BATTLE_MAP) (function buildCovers() {
  let seed = 11;
  const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // валун: колотая неровная глыба, снизу темнее (земля, тень), сверху лишайник, крап и трещины — текстурой
  const rockTex = (function () { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#cfcfcf'; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) { const v = 120 + Math.random() * 130 | 0; x.fillStyle = 'rgba(' + v + ',' + v + ',' + (v - 6) + ',.16)'; x.beginPath(); x.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 16, 3 + Math.random() * 9, Math.random() * 3, 0, 7); x.fill(); }
    for (let i = 0; i < 900; i++) { const v = Math.random() < 0.6 ? 70 : 240; x.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',.28)'; x.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6); }
    x.strokeStyle = 'rgba(40,38,34,.5)'; for (let i = 0; i < 6; i++) { x.lineWidth = 0.6 + Math.random(); let a = Math.random() * 128, b = Math.random() * 128; x.beginPath(); x.moveTo(a, b); for (let j = 0; j < 6; j++) { a += (Math.random() - 0.5) * 34; b += (Math.random() - 0.3) * 22; x.lineTo(a, b); } x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; })();
  const rockGeo = (function () { const g = new THREE.IcosahedronGeometry(1, 1), a = g.attributes.position.array, n = a.length / 3, cl = new Float32Array(n * 3), uv = g.attributes.uv.array;
    const hs = (x, y, z) => { const q = Math.sin(Math.round(x * 40) * 12.99 + Math.round(y * 40) * 78.23 + Math.round(z * 40) * 37.72) * 43758.5453; return q - Math.floor(q); };
    for (let i = 0; i < n; i++) { const x = a[i * 3], y = a[i * 3 + 1], z = a[i * 3 + 2], k = 0.8 + hs(x, y, z) * 0.24; a[i * 3] = x * k; a[i * 3 + 1] = y * k * (y > 0.6 ? 0.9 : 1); a[i * 3 + 2] = z * k;
      const lo = clamp((y + 0.55) / 0.8, 0, 1), m = clamp((y - 0.35) * 1.6, 0, 1) * (0.35 + hs(z, x, y) * 0.65) * 0.5, sh = (0.5 + 0.5 * lo) * (0.9 + hs(y, z, x) * 0.2);
      cl[i * 3] = sh * lerp(1, 0.72, m); cl[i * 3 + 1] = sh * lerp(0.98, 0.86, m); cl[i * 3 + 2] = sh * lerp(0.94, 0.5, m); uv[i * 2] *= 3; uv[i * 2 + 1] *= 2; }
    g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.computeVertexNormals(); return g; })();
  const rockM = new THREE.MeshLambertMaterial({ color: 0x86827a, map: rockTex, vertexColors: true });
  const wreckGeo = merge([
    BX(2.5, 1.0, 6.2, 0, 0.75, 0, 0x4d3f31), BX(2.3, 0.5, 4.2, 0, 1.45, 0.4, 0x3e332a), BX(1.3, 0.5, 1.6, 0, 1.95, -0.2, 0x36302a),
    CY(0.07, 0.07, 1.8, 0, 2.0, -1.6, 0x2a2622, Math.PI / 2 + 0.25), BX(2.6, 0.12, 6.3, 0, 0.27, 0, 0x2b2621),
    ...[-2.2, -0.8, 0.8, 2.2].flatMap((z) => [CY(0.45, 0.45, 0.3, -1.25, 0.45, z, 0x1f1d1b, 0, 0, Math.PI / 2, 10), CY(0.45, 0.45, 0.3, 1.25, 0.45, z, 0x1f1d1b, 0, 0, Math.PI / 2, 10)]),
  ]);
  const blockGeo = merge([BX(0.7, 0.95, 2.4, -0.9, 0.475, 0, 0x9d9a91), BX(0.7, 0.95, 2.4, 0.0, 0.475, 0.2, 0x938f86, 0, 0.1), BX(0.7, 0.95, 2.4, 0.9, 0.475, -0.1, 0xa29f96, 0, -0.08)]);
  const hayGeo = merge([CY(0.75, 0.75, 1.3, 0, 0.75, 0, 0xb59a52, 0, 0, Math.PI / 2, 12), CY(0.75, 0.75, 1.3, 1.45, 0.75, 0.3, 0xa88f4a, 0, 0, Math.PI / 2, 12)]);
  const logGeo = merge([CY(0.22, 0.22, 3.6, 0, 0.22, 0, 0x6a4c30, 0, 0, Math.PI / 2), CY(0.22, 0.22, 3.6, 0, 0.22, 0.45, 0x5f442b, 0, 0, Math.PI / 2), CY(0.22, 0.22, 3.6, 0, 0.6, 0.22, 0x6f5034, 0, 0, Math.PI / 2)]);
  let tries = 0;
  while (covers.length < 100 && tries++ < 3000) {
    const x = (R() - 0.5) * 1200, z = -230 - R() * 1650;
    if (Math.abs(z - SS.riverZ(x)) < 45) continue;
    if (FOREST.some((f) => Math.hypot(x - f.x, z - f.z) < f.r + 6)) continue;
    if (covers.some((c) => Math.hypot(c.c.x - x, c.c.z - z) < 30)) continue;
    const t = R(), yaw = (R() - 0.5) * 1.2;
    let mesh, hx, hz, h;
    if (t < 0.35) { const sx = 1.2 + R() * 1.6, sy = 0.9 + R() * 0.8, sz = 1.0 + R() * 1.2; mesh = new THREE.Mesh(rockGeo, rockM); mesh.scale.set(sx, sy, sz); mesh.rotation.set(R(), R() * 3, R() * 0.4); hx = sx * 0.85; hz = sz * 0.85; h = sy * 0.95; }
    else if (t < 0.52) { mesh = new THREE.Mesh(wreckGeo, lamV); hx = 1.3; hz = 3.1; h = 2.1; }
    else if (t < 0.68) { mesh = new THREE.Mesh(blockGeo, lamV); hx = 1.3; hz = 1.3; h = 0.95; }
    else if (t < 0.86) { mesh = new THREE.Mesh(hayGeo, lamV); hx = 1.4; hz = 0.8; h = 1.5; }
    else { mesh = new THREE.Mesh(logGeo, lamV); hx = 1.8; hz = 0.55; h = 0.85; }
    const gy = terrainH(x, z);
    mesh.position.set(x, gy - (t < 0.35 ? 0.15 : 0), z); if (t >= 0.35) mesh.rotation.y = yaw;
    mesh.castShadow = SHD; mesh.receiveShadow = SHD; fieldGroup.add(mesh);
    const ang = t < 0.35 ? 0 : yaw;
    const u = new V3(Math.cos(ang), 0, -Math.sin(ang)), nn = new V3(Math.sin(ang), 0, Math.cos(ang));
    const cv = { c: new V3(x, gy, z), u, n: nn, mn: [-hx, -0.3, -hz], mx: [hx, h, hz], h, pts: { h: [], r: [] } };
    const ext = Math.abs(hz * Math.cos(ang)) + Math.abs(hx * Math.sin(ang));
    const wx = Math.max(0.6, Math.abs(hx * Math.cos(ang)) * 0.6);
    [-wx, 0, wx].forEach((o) => { cv.pts.h.push({ pos: new V3(x + o, 0, z + ext + 0.8), used: null }); cv.pts.r.push({ pos: new V3(x + o * 1.3, 0, z - ext - 1.1), used: null }); });
    cv.pts.h.concat(cv.pts.r).forEach((p) => { p.pos.y = terrainH(p.pos.x, p.pos.z); });
    covers.push(cv);
  }
  // каменные россыпи и валуны — укрытие, пуля не пробивает
  { const geo = rockGeo, N = 260; const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: rockTex, vertexColors: true });
    const im = new THREE.InstancedMesh(geo, mat, N); im.frustumCulled = false; let k = 0; const col = new THREE.Color(), dm = new THREE.Object3D();
    const put = (x, z, s) => { if (k >= N) return; const gy = terrainH(x, z); if (gy < -0.6) return; const sx = s * (0.8 + R() * 0.6), sy = s * (0.55 + R() * 0.4), sz = s * (0.8 + R() * 0.6);
      dm.position.set(x, gy + sy * 0.35, z); dm.rotation.set(R() * 0.5, R() * TAU, R() * 0.5); dm.scale.set(sx, sy, sz); dm.updateMatrix(); im.setMatrixAt(k, dm.matrix);
      const v = 0.42 + R() * 0.22; col.setRGB(v * (0.98 + R() * 0.06), v * (0.95 + R() * 0.05), v * (0.88 + R() * 0.06)); im.setColorAt(k++, col);
      SS.addObst({ x, z, r: Math.min(sx, sz) * 0.85, y0: gy - 0.5, y1: gy + sy * 1.2 });
      if (sy > 0.75 && Math.min(sx, sz) > 0.9) { const o = Math.min(sx, sz) * 0.85 + 0.7; ROCKSP.h.push({ pos: new V3(x, terrainH(x, z + o), z + o), used: null }); ROCKSP.r.push({ pos: new V3(x, terrainH(x, z - o), z - o), used: null }); } };
    for (let c = 0; c < 9; c++) { const cx = (R() - 0.5) * 1200, cz = -260 - R() * 1500; if (Math.abs(cz - SS.riverZ(cx)) < 50 || FOREST.some((f) => Math.hypot(cx - f.x, cz - f.z) < f.r + 8)) continue; for (let i = 0; i < 18; i++) put(cx + (R() - 0.5) * 60, cz + (R() - 0.5) * 40, 0.5 + R() * 1.1); }
    for (let i = 0; i < 90; i++) { const x = (R() - 0.5) * 1300, z = -200 - R() * 1800; if (Math.abs(z - SS.riverZ(x)) < 40 || FOREST.some((f) => Math.hypot(x - f.x, z - f.z) < f.r + 4)) continue; put(x, z, 0.6 + R() * 1.2); }
    im.count = k; im.castShadow = SHD; im.receiveShadow = SHD; fieldGroup.add(im); }
  // точки на южных опушках лесов — роботы прячутся за деревьями
  for (const f of FOREST) {
    if (f.belt) { if (Math.random() < 0.35) { const x = f.x, z = f.z + 4; forestSpots.push({ pos: new V3(x, terrainH(x, z), z), used: null, forest: true }); } continue; }
    for (let k = 0; k < 7; k++) { const a = Math.PI * (0.15 + 0.7 * k / 6); const x = f.x + Math.cos(a) * f.r * 0.8, z = f.z + Math.sin(a) * f.r * 0.8; if (terrainH(x, z) < -0.5) continue; forestSpots.push({ pos: new V3(x, terrainH(x, z), z), used: null, forest: true }); }
  }
})();
/* ================= расширение карты: лагерь-укрепление, деревня, мельница, позиции противника ================= */
const SOLID = [];          // сплошные стены (игрок не проходит)
const ELEV = [];           // площадки с лестницей (мельница)
const POI = {};            // именованные позиции для приказов
const CCP = [];            // медпункты: сюда тащат раненых
const VILL = new V3(-35, 0, 292), EVILL = new V3(0, 0, -1985);
let ARMORY = null, MILLB = null;
function wallCover(x, z, ang, len, thick, h, o) {
  o = o || {};
  const gy = o.gy != null ? o.gy : terrainH(x, z);
  const u = new V3(Math.cos(ang), 0, -Math.sin(ang)), nn = new V3(Math.sin(ang), 0, Math.cos(ang));
  const cv = { c: new V3(x, gy, z), u, n: nn, mn: [-len / 2, -0.5, -thick / 2], mx: [len / 2, h, thick / 2], h, pts: { h: [], r: [] }, ns: !!o.ns, struct: true };
  covers.push(cv);
  if (o.solid !== false) SOLID.push({ c: cv.c, u, n: nn, hx: len / 2, hz: thick / 2, h, elev: o.elev || null });
  if (o.bags) {
    const rows = Math.round(h / 0.2);
    for (let r = 0; r < rows; r++) for (let s = -len / 2 + 0.3 + (r % 2) * 0.28; s < len / 2 - 0.25; s += 0.56) {
      for (let t = 0; t < Math.max(1, Math.round(thick / 0.36)); t++) { const off = (t - (Math.round(thick / 0.36) - 1) / 2) * 0.34; bag(x + u.x * s + nn.x * off, gy + 0.1 + r * 0.2, z + u.z * s + nn.z * off, ang); }
    }
  }
  return cv;
}
function spotAt(x, z, yaw, extra) { const y = terrainH(x, z); return Object.assign({ pos: new V3(x, y, z), yaw: yaw || 0, used: null }, extra || {}); }
if (BATTLE_MAP) (function buildWorld() {
  const plank = 0x6b5238, plankD = 0x4f3c29, white = 0xcfc7b4, roofC = 0x5d3a2c, roofS = 0x6f6f6a, glass = 0x1b2024;
  // дом: стены, окна, дверь, двускатная крыша, труба
  function houseGeo(w, d, h, wall, roof) {
    MATID.set(wall, 6);
    const it = [BX(w + 0.2, 0.6, d + 0.2, 0, -0.1, 0, 0x6b6458), BX(w, h, d, 0, h / 2, 0, wall)];
    for (const sx of [-1, 1]) for (let k = 0; k < Math.max(1, Math.floor(w / 2.6)); k++) { const ox = -w / 2 + (k + 0.5) * w / Math.max(1, Math.floor(w / 2.6)); it.push(BX(0.8, 0.9, 0.06, ox, h * 0.58, sx * (d / 2 + 0.02), glass)); it.push(BX(0.96, 0.08, 0.1, ox, h * 0.58 - 0.5, sx * (d / 2 + 0.04), white)); }
    it.push(BX(0.06, 0.9, 0.8, w / 2 + 0.02, h * 0.58, 0, glass), BX(0.06, 0.9, 0.8, -w / 2 - 0.02, h * 0.58, 0, glass));
    it.push(BX(0.95, 1.9, 0.08, w * 0.25, 0.95, d / 2 + 0.03, plankD));
    const rh = Math.min(2.2, d * 0.4), sl = Math.hypot(d / 2 + 0.35, rh), a = Math.atan2(rh, d / 2 + 0.35);
    it.push(BX(w + 0.7, 0.12, sl, 0, h + rh / 2, (d / 2 + 0.35) / 2, roof, a), BX(w + 0.7, 0.12, sl, 0, h + rh / 2, -(d / 2 + 0.35) / 2, roof, -a));
    const tri = new THREE.Shape(); tri.moveTo(-d / 2, 0); tri.lineTo(d / 2, 0); tri.lineTo(0, rh); tri.lineTo(-d / 2, 0);
    for (const sx of [-1, 1]) { const g = new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(sx * w / 2 - (sx > 0 ? 0.12 : 0), h, 0); it.push([g, wall]); }
    it.push(BX(0.5, 1.4, 0.5, -w * 0.3, h + rh * 0.6, d * 0.15, 0x7a6e62));
    return merge(it, 2.4);
  }
  function house(x, z, w, d, yaw, wall, roof) {
    let gy = Infinity; for (const sx of [-1, 1]) for (const sz of [-1, 1]) gy = Math.min(gy, terrainH(x + sx * w / 2, z + sz * d / 2));
    const m = new THREE.Mesh(houseGeo(w, d, 2.8, wall, roof), lamV); m.position.set(x, gy, z); m.rotation.y = yaw; m.castShadow = SHD; m.receiveShadow = SHD; fieldGroup.add(m);
    aoDecal(x, z, w, d, yaw);
    wallCover(x, z, yaw, w, d, 2.8, { gy });
    ROOFS.push({ x, z, yaw, hw: w / 2 - 0.15, hd: d / 2 - 0.15, R2: (w * w + d * d) / 4 });
    return { x, z, w, d, yaw, gy };
  }
  function shed(x, z, w, d, yaw, open) {
    const gy = terrainH(x, z), it = [BX(w, 0.08, d, 0, 0.04, 0, plankD), BX(w, 2.4, 0.1, 0, 1.2, -d / 2, plank), BX(0.1, 2.4, d, -w / 2, 1.2, 0, plank), BX(0.1, 2.4, d, w / 2, 1.2, 0, plank)];
    if (!open) it.push(BX(w * 0.55, 2.4, 0.1, -w * 0.22, 1.2, d / 2, plank));
    for (let i = -w / 2 + 0.4; i < w / 2; i += 0.8) it.push(BX(0.04, 2.38, 0.02, i, 1.2, -d / 2 - 0.06, plankD));
    it.push(BX(w + 0.5, 0.1, d + 0.6, 0, 2.55, 0, roofS, 0.08));
    const m = new THREE.Mesh(merge(it, 2.0), lamV); m.position.set(x, gy, z); m.rotation.y = yaw; m.castShadow = SHD; m.receiveShadow = SHD; fieldGroup.add(m);
    aoDecal(x, z, w, d, yaw, 1.1);
    ROOFS.push({ x, z, yaw, hw: w / 2 - 0.1, hd: d / 2 - 0.1, R2: (w * w + d * d) / 4 });
    const u = new V3(Math.cos(yaw), 0, -Math.sin(yaw)), nn = new V3(Math.sin(yaw), 0, Math.cos(yaw));
    const W = (lx, lz, len, th, a) => wallCover(x + u.x * lx + nn.x * lz, z + u.z * lx + nn.z * lz, yaw + (a || 0), len, th, 2.4, { gy });
    W(0, -d / 2, w, 0.2); W(-w / 2, 0, d, 0.2, Math.PI / 2); W(w / 2, 0, d, 0.2, Math.PI / 2); if (!open) W(-w * 0.22, d / 2, w * 0.55, 0.2);
    return { m, gy, u, nn };
  }

  // ===== лагерь: укрытие из мешков в 2 м (две комнаты), склад, оружейка =====
  { const cx = -36, cz = 123, W2 = 6, D2 = 4, H = 2.0;
    wallCover(cx, cz - D2, 0, W2 * 2 + 0.5, 0.7, H, { bags: true });                        // северная стена (к противнику)
    wallCover(cx - W2, cz, Math.PI / 2, D2 * 2, 0.7, H, { bags: true });                    // западная
    wallCover(cx + W2, cz, Math.PI / 2, D2 * 2, 0.7, H, { bags: true });                    // восточная
    wallCover(cx, cz - 0.9, Math.PI / 2, D2 * 2 - 2.2, 0.4, H, { bags: true, gy: terrainH(cx, cz) });   // перегородка с проходом
    wallCover(cx - 4.1, cz + D2, 0, 3.8, 0.7, H, { bags: true }); wallCover(cx + 4.1, cz + D2, 0, 3.8, 0.7, H, { bags: true });   // южная, два входа
    const net = new THREE.Mesh(new THREE.PlaneGeometry(W2 * 2 + 1, D2 * 2 + 1), new THREE.MeshLambertMaterial({ color: 0x4d5a33, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    net.rotation.x = -Math.PI / 2; net.position.set(cx, terrainH(cx, cz) + 2.35, cz); fieldGroup.add(net);
    for (const [px, pz] of [[-W2, -D2], [W2, -D2], [-W2, D2], [W2, D2]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5), new THREE.MeshLambertMaterial({ color: 0x4a3a28 })); p.position.set(cx + px, terrainH(cx + px, cz + pz) + 1.2, cz + pz); fieldGroup.add(p); }
    POI.camp = { name: 'Лагерь (укрытие)', spots: [[-3.5, -2.3], [-1.8, -2.3], [1.8, -2.3], [3.5, -2.3], [-3.5, 1.5], [3.5, 1.5]].map(([dx, dz]) => spotAt(cx + dx, cz + dz, 0)) };
    CCP.push({ pos: new V3(cx - 3, terrainH(cx - 3, cz + 1), cz + 1), name: 'медпункт в лагере' });
    shed(30, 124, 6, 4.2, 0.05, false);                                                    // склад
    for (let i = 0; i < 4; i++) addCrate(26.5 + i * 1.3, 128.2, 0.05, false);
    const ar = shed(31, 142, 4.2, 3, Math.PI, true);                                        // оружейка (открыта к лагерю)
    const rackGeo = merge([BX(3.2, 0.08, 0.3, 0, 1.0, 0, plankD), BX(3.2, 0.08, 0.3, 0, 0.35, 0, plankD), ...[-1.2, -0.6, 0, 0.6, 1.2].map((x) => BX(0.06, 1.0, 0.08, x, 0.95, -0.05, 0x1f1f1f, 0.12)), ...[-1.2, -0.6, 0, 0.6, 1.2].map((x) => BX(0.07, 0.35, 0.06, x, 0.55, -0.02, 0x4a2e22, 0.12))]);
    const rack = new THREE.Mesh(rackGeo, lamV); rack.position.set(31, ar.gy, 142 + 1.1); rack.rotation.y = Math.PI; fieldGroup.add(rack);
    ARMORY = new V3(31, ar.gy, 142 - 2.2);
  }

  // ===== медпост за гребнем высоты =====
  { const x = 6, z = 66, gy = terrainH(x, z);
    for (let k = 0; k < 18; k++) { const a = k / 18 * TAU; if (Math.abs(a - Math.PI / 2) < 0.4) continue; const bx = x + Math.cos(a) * 2.6, bz = z + Math.sin(a) * 2.6; for (let r = 0; r < 3; r++) bag(bx, terrainH(bx, bz) + 0.1 + r * 0.2, bz, a + Math.PI / 2); }
    const fl = new THREE.Mesh(merge([BX(0.05, 2.6, 0.05, 0, 1.3, 0, 0x4a3a28), BX(0.9, 0.6, 0.02, 0.47, 2.25, 0, 0xffffff), BX(0.55, 0.14, 0.03, 0.47, 2.25, 0, 0xc62020), BX(0.14, 0.45, 0.03, 0.47, 2.25, 0, 0xc62020)]), lamV);
    fl.position.set(x + 2.9, gy, z); fieldGroup.add(fl);
    CCP.push({ pos: new V3(x, gy, z), name: 'медпост за гребнем' }); }
  // ===== деревня — опорный пункт при отходе =====
  { const H_ = [[-82, 262, 7, 5, 0.1, 0xd9cfb8, roofC], [-50, 257, 6, 5, -0.05, 0xc8c3b4, roofS], [-14, 262, 6, 5, 0.08, 0xd2c6a6, roofC], [16, 271, 5, 4.5, 0, 0xb9b2a0, roofS],
      [-96, 300, 6, 5, 0.2, 0xcabfa4, roofS], [-62, 304, 7, 5, 0, 0xd8cfba, roofC], [-22, 300, 6, 5, -0.1, 0xc4bca9, roofC], [8, 310, 5, 5, 0.05, 0xd5cbb3, roofS], [-42, 336, 9, 6, 0, 0xe0d8c8, 0x55301f]];
    const hs = H_.map((h) => house(...h));
    const sp = [];
    hs.forEach((h) => { const u = new V3(Math.cos(h.yaw), 0, -Math.sin(h.yaw)), nn = new V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
      for (const sx of [-1, 1]) { const lx = sx * (h.w / 2 + 0.8), lz = -h.d / 2 + 0.6; sp.push(spotAt(h.x + u.x * lx + nn.x * lz, h.z + u.z * lx + nn.z * lz, 0)); } });
    // мешки на северной окраине
    [[-86, 246], [-46, 243], [-6, 247], [26, 252]].forEach(([x, z]) => { wallCover(x, z, 0, 6, 0.7, 1.2, { bags: true, solid: false }); for (const o of [-2, 0, 2]) sp.push(spotAt(x + o, z + 1.4, 0)); });
    // забор
    const fence = merge([...Array(12)].map((_, i) => BX(0.08, 1.1, 0.08, -5.5 + i, 0.55, 0, plankD)).concat([BX(12, 0.08, 0.04, 0, 0.8, 0, plank), BX(12, 0.08, 0.04, 0, 0.4, 0, plank)]));
    [[-110, 280, Math.PI / 2], [-110, 318, Math.PI / 2], [30, 292, Math.PI / 2], [-70, 352, 0], [-20, 352, 0]].forEach(([x, z, a]) => { const f = new THREE.Mesh(fence, lamV); f.position.set(x, terrainH(x, z), z); f.rotation.y = a; fieldGroup.add(f); });
    // колодец
    { const w = new THREE.Mesh(merge([CY(0.8, 0.85, 0.9, 0, 0.45, 0, 0x8a8478, 0, 0, 0, 10), BX(0.1, 1.6, 0.1, -0.7, 1.2, 0, plankD), BX(0.1, 1.6, 0.1, 0.7, 1.2, 0, plankD), BX(1.8, 0.1, 1.2, 0, 2.05, 0, roofS, 0.15)]), lamV); w.position.set(-40, terrainH(-40, 282), 282); fieldGroup.add(w); }
    POI.vil = { name: 'Деревня', spots: sp };
    CCP.push({ pos: new V3(-42, terrainH(-42, 344), 344), name: 'медпункт в деревне' });
  }

  // ===== мельница слева: площадка на 7 м, лестница с юга =====
  { const x = -285, z = -45, gy = terrainH(x, z) - 0.2, top = 7.2, hx = 1.9;
    const it = [BX(4.0, 1.0, 4.0, 0, 0.3, 0, 0x7d7464), BX(3.8, top - 0.2, 3.8, 0, top / 2, 0, 0xb3a690), BX(4.6, 0.2, 4.6, 0, top, 0, plankD)];
    for (const [px, pz, w, d] of [[0, -2.25, 4.6, 0.1], [-2.25, 0, 0.1, 4.6], [2.25, 0, 0.1, 4.6]]) it.push(BX(w, 0.9, d, px, top + 0.55, pz, plank));
    for (const sx of [-0.45, 0.45]) it.push(BX(0.07, top + 0.9, 0.07, sx, (top + 0.9) / 2, 2.35, plankD));
    for (let y = 0.35; y < top; y += 0.35) it.push(BX(0.9, 0.05, 0.05, 0, y, 2.35, plankD));
    const m = new THREE.Mesh(merge(it, 3.5), lamV); m.position.set(x, gy, z); m.castShadow = SHD; m.receiveShadow = SHD; fieldGroup.add(m);
    aoDecal(x, z, 4, 4, 0, 1.6);
    const bl = new THREE.Group(); bl.position.set(x, gy + top - 1.6, z - 2.05); fieldGroup.add(bl);
    { const parts = []; for (let k = 0; k < 4; k++) { const g = new THREE.BoxGeometry(0.55, 5.0, 0.06); g.translate(0, 2.7, 0); g.rotateZ(k * Math.PI / 2); parts.push([g, 0xd8d0bc]); const g2 = new THREE.BoxGeometry(0.08, 5.2, 0.1); g2.translate(0.3, 2.6, 0.04); g2.rotateZ(k * Math.PI / 2); parts.push([g2, 0x5f4a32]); }
      bl.add(new THREE.Mesh(merge(parts), lamV)); }
    bl.rotation.z = 0.4; MILLB = bl;
    const e = { c: new V3(x, gy, z), u: new V3(1, 0, 0), n: new V3(0, 0, 1), hx, hz: hx, top, lad: [0.55, hx, hx + 1.7] };
    ELEV.push(e);
    wallCover(x, z, 0, 3.8, 3.8, top - 0.1, { gy, elev: e, ns: true });
    const rail = { c: new V3(x, gy, z - 2.25), u: new V3(1, 0, 0), n: new V3(0, 0, 1), mn: [-2.3, top, -0.08], mx: [2.3, top + 1.0, 0.08], h: top + 1, pts: { h: [], r: [] }, struct: true, ns: true }; covers.push(rail);
    const via = new V3(x, terrainH(x, z + hx + 2.4), z + hx + 2.4);
    POI.mill = { name: 'Мельница (верх)', spots: [[-0.9, -1.2], [0.9, -1.2], [0, 0.4]].map(([dx, dz]) => Object.assign(spotAt(x + dx, z + dz, 0), { via, mill: true })) };
    POI.mill.spots.forEach((s) => { s.pos.y = gy + 0.2 + top; });
  }

  // ===== густая посадка справа (деревья — в game.js) =====
  POI.belt = { name: 'Посадка справа', spots: [] };
  for (let zz = -235; zz <= -45; zz += 24) { const x = 285 + 8 * Math.sin(zz / 50) - 6; POI.belt.spots.push(spotAt(x, zz - 6, 0, { forest: true })); }

  // ===== противник: деревня и укрепления у дальних холмов =====
  { const H_ = [[-70, -2005, 7, 5, Math.PI, 0xb8b0a0, roofS], [-30, -2012, 6, 5, Math.PI + 0.1, 0xc2b8a4, roofC], [12, -2000, 6, 5, Math.PI - 0.05, 0xb3ad9e, roofS], [52, -2010, 7, 5, Math.PI, 0xc9bfa8, roofC], [-45, -2045, 8, 6, Math.PI, 0xa9a394, roofS], [25, -2048, 6, 5, Math.PI, 0xbdb4a2, roofC]];
    const ehs = H_.map((h) => house(...h)), esp = [];
    ehs.forEach((h) => { const u = new V3(Math.cos(h.yaw), 0, -Math.sin(h.yaw)), nn = new V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
      for (const sx of [-1, 1]) { const lx = sx * (h.w / 2 + 0.8), lz = -h.d / 2 + 0.6; esp.push(spotAt(h.x + u.x * lx + nn.x * lz, h.z + u.z * lx + nn.z * lz, Math.PI)); } });
    POI.evil = { name: 'Деревня противника', spots: esp };
    [[-110, -1905], [-60, -1900], [-10, -1898], [40, -1902], [90, -1908]].forEach(([x, z]) => { const cv = wallCover(x, z, 0, 7, 0.7, 1.2, { bags: true, solid: false }); for (const o of [-2.4, 0, 2.4]) cv.pts.r.push({ pos: new V3(x + o, terrainH(x + o, z - 1.4), z - 1.4), used: null }); });
    POI.efort = { name: 'Позиции противника', spots: [] };
  }
  bagMesh.count = nBags; bagMesh.instanceMatrix.needsUpdate = true;
})();
// склейка неподвижной геометрии поля: сотни отдельных мешей → несколько крупных по участкам 300×300 м (меньше вызовов отрисовки)
if (BATTLE_MAP) buildAODecals();
if (BATTLE_MAP) (function batchStatic() {
  fieldGroup.updateMatrixWorld(true);
  const groups = new Map(), drop = [];
  for (const m of fieldGroup.children) {
    if (!m.isMesh || m.isInstancedMesh || m.children.length || m.material.transparent) continue;
    const g0 = m.geometry; if (!g0.attributes.position) continue;
    const at = ['position', 'normal'].concat(g0.attributes.uv && m.material.map ? ['uv'] : [], g0.attributes.color && m.material.vertexColors ? ['color'] : [], g0.attributes.aMat ? ['aMat'] : []);
    if (!g0.attributes.normal) continue;
    const ck = Math.floor(m.position.x / 300) + ':' + Math.floor(m.position.z / 300);
    const key = m.material.uuid + '|' + at.join(',') + '|' + ck;
    let G = groups.get(key); if (!G) groups.set(key, G = { mat: m.material, at, list: [], cast: false });
    G.list.push(m); G.cast = G.cast || m.castShadow; drop.push(m);
  }
  for (const G of groups.values()) {
    if (G.list.length < 2) { G.list.forEach((m) => drop.splice(drop.indexOf(m), 1)); continue; }
    const parts = G.list.map((m) => { const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()); g.applyMatrix4(m.matrixWorld); return g; });
    const n = parts.reduce((a, g) => a + g.attributes.position.count, 0), out = new THREE.BufferGeometry();
    for (const name of G.at) {
      const sz = parts[0].attributes[name].itemSize, arr = new Float32Array(n * sz); let o = 0;
      for (const g of parts) { const A = g.attributes[name]; arr.set(A.array.length === A.count * sz ? A.array : Float32Array.from({ length: A.count * sz }, (_, i) => A.array[i]), o); o += A.count * sz; }
      out.setAttribute(name, new THREE.BufferAttribute(arr, sz));
    }
    out.computeBoundingSphere();
    const mm = new THREE.Mesh(out, G.mat); mm.castShadow = G.cast; mm.receiveShadow = SHD; mm.matrixAutoUpdate = false; fieldGroup.add(mm);
  }
  drop.forEach((m) => fieldGroup.remove(m));
})();
// площадки (мельница): высота над землёй
function elevY(x, z) {
  for (const e of ELEV) {
    const lx = (x - e.c.x) * e.u.x + (z - e.c.z) * e.u.z, lz = (x - e.c.x) * e.n.x + (z - e.c.z) * e.n.z;
    if (Math.abs(lx) <= e.hx + 0.25 && Math.abs(lz) <= e.hz + 0.25) return e.top + 0.2 + e.c.y - terrainH(x, z);
    if (Math.abs(lx) <= e.lad[0] && lz > e.lad[1] && lz < e.lad[2]) return (e.top + 0.2 + e.c.y - terrainH(x, z)) * (1 - (lz - e.lad[1]) / (e.lad[2] - e.lad[1]));
  }
  return 0;
}
// игрок не проходит сквозь стены и дома; на мельницу — только по лестнице
function solidPush() {
  const cy = elevY(P.x, P.z);
  for (const s of SOLID) {
    const lx = (P.x - s.c.x) * s.u.x + (P.z - s.c.z) * s.u.z, lz = (P.x - s.c.x) * s.n.x + (P.z - s.c.z) * s.n.z;
    const px = s.hx + 0.32 - Math.abs(lx), pz = s.hz + 0.32 - Math.abs(lz);
    if (px <= 0 || pz <= 0) continue;
    if (s.elev && (B.pElev || 0) > 4.5) continue;            // уже наверху
    if (px < pz) { const k = px * Math.sign(lx || 1); P.x += s.u.x * k; P.z += s.u.z * k; }
    else { const k = pz * Math.sign(lz || 1); P.x += s.n.x * k; P.z += s.n.z * k; }
  }
  // наверху и на лестнице: перила не пускают, слезть можно только по лестнице
  if ((B.pElev || 0) > 0.3) for (const e of ELEV) {
    let lx = (P.x - e.c.x) * e.u.x + (P.z - e.c.z) * e.u.z, lz = (P.x - e.c.x) * e.n.x + (P.z - e.c.z) * e.n.z;
    if (Math.abs(lx) > e.hx + 2.5 || lz < -e.hz - 2.5 || lz > e.lad[2] + 1) continue;
    if (lz <= e.hz) { lx = clamp(lx, -(e.hx + 0.05), e.hx + 0.05); lz = Math.max(lz, -(e.hz + 0.05)); }
    else if (Math.abs(lx) > e.lad[0]) { if (lz < e.hz + 0.45) lz = e.hz; else lx = clamp(lx, -e.lad[0] + 0.02, e.lad[0] - 0.02); }
    P.x = e.c.x + e.u.x * lx + e.n.x * lz; P.z = e.c.z + e.u.z * lx + e.n.z * lz;
  }
  B.pElev = elevY(P.x, P.z);
  if (MILLB) MILLB.rotation.z += 0.004;
}

// бойцы ИИ тоже не проходят сквозь дома и стены (кроме площадки мельницы)
function unitSolidPush(p, r) {
  for (const s of SOLID) {
    if (s.elev) continue;
    const dx = p.x - s.c.x, dz = p.z - s.c.z, R = s.hx + s.hz + r; if (dx > R || dx < -R || dz > R || dz < -R) continue;
    const lx = dx * s.u.x + dz * s.u.z, lz = dx * s.n.x + dz * s.n.z, px = s.hx + r - Math.abs(lx), pz = s.hz + r - Math.abs(lz);
    if (px <= 0 || pz <= 0) continue;
    if (px < pz) { const k = px * Math.sign(lx || 1); p.x += s.u.x * k; p.z += s.u.z * k; } else { const k = pz * Math.sign(lz || 1); p.x += s.n.x * k; p.z += s.n.z * k; }
  }
}
function segBox(bx, p0, p1) {
  const ox = p0.x - bx.c.x, oz = p0.z - bx.c.z, oy = p0.y - bx.c.y;
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {   // без временных массивов: функция вызывается тысячи раз за кадр
    const s = i === 0 ? ox * bx.u.x + oz * bx.u.z : i === 1 ? oy : ox * bx.n.x + oz * bx.n.z, e = i === 0 ? dx * bx.u.x + dz * bx.u.z : i === 1 ? dy : dx * bx.n.x + dz * bx.n.z;
    if (Math.abs(e) < 1e-9) { if (s < bx.mn[i] || s > bx.mx[i]) return null; continue; }
    let a = (bx.mn[i] - s) / e, b = (bx.mx[i] - s) / e;
    if (a > b) { const t = a; a = b; b = t; }
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return t0;
}
function nearBox(bx, p0, p1, r) { return !((p0.z - bx.c.z > r && p1.z - bx.c.z > r) || (p0.z - bx.c.z < -r && p1.z - bx.c.z < -r) || (p0.x - bx.c.x > r + 4 && p1.x - bx.c.x > r + 4) || (p0.x - bx.c.x < -r - 4 && p1.x - bx.c.x < -r - 4)); }
// сетка укрытий и брустверов: пуля проверяет только ячейки на своём пути (раньше — все укрытия карты на каждом шаге)
const SG = { cell: 16, map: new Map(), sig: -1, dirty: true, q: 0 };
function sgBuild() {
  SG.map.clear(); SG.sig = covers.length * 100003 + parapets.length; SG.dirty = false;
  for (const pp of parapets) pp._par = true;
  for (const bx of parapets.concat(covers)) {
    const r = Math.hypot(Math.max(-bx.mn[0], bx.mx[0]), Math.max(-bx.mn[2], bx.mx[2])) + 4.5;
    for (let i = Math.floor((bx.c.x - r) / SG.cell); i <= Math.floor((bx.c.x + r) / SG.cell); i++) for (let j = Math.floor((bx.c.z - r) / SG.cell); j <= Math.floor((bx.c.z + r) / SG.cell); j++) { const k = i * 100003 + j; let a = SG.map.get(k); if (!a) SG.map.set(k, a = []); a.push(bx); }
  }
}
function staticHit(p0, p1) {
  if (SG.dirty || SG.sig !== covers.length * 100003 + parapets.length) sgBuild();
  let best = null; const q = ++SG.q;
  const dx = p1.x - p0.x, dz = p1.z - p0.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (SG.cell * 0.5)));
  let lk = null;
  for (let i = 0; i <= n; i++) {
    const k = Math.floor((p0.x + dx * i / n) / SG.cell) * 100003 + Math.floor((p0.z + dz * i / n) / SG.cell); if (k === lk) continue; lk = k;
    const a = SG.map.get(k); if (!a) continue;
    for (const bx of a) { if (bx._q === q) continue; bx._q = q; const t = segBox(bx, p0, p1); if (t != null && (best == null || t < best)) best = t; }
  }
  const ot = SS.obstHit(p0, p1); if (ot != null && (best == null || ot < best)) best = ot;
  if (PITS.length) { const pt = SS.pitSeg(p0, p1); if (pt != null && (best == null || pt < best)) best = pt; }
  return best;
}
// длина пути отрезка внутри круга (лес)
function chordLen(f, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz; if (L2 < 1e-6) return 0;
  const fx = a.x - f.x, fz = a.z - f.z;
  const B2 = fx * dx + fz * dz, C = fx * fx + fz * fz - f.r * f.r, disc = B2 * B2 - L2 * C;
  if (disc <= 0) return 0;
  const sq = Math.sqrt(disc); const t0 = clamp((-B2 - sq) / L2, 0, 1), t1 = clamp((-B2 + sq) / L2, 0, 1);
  return (t1 - t0) * Math.sqrt(L2);
}
function forestBetween(a, b) { let s = 0; for (const f of FOREST) { if (Math.abs(f.x - (a.x + b.x) / 2) > f.r + Math.abs(a.x - b.x) / 2 + 2) continue; s += chordLen(f, a, b); if (s > 40) return s; } return s; }
function inForest(p) { for (const f of FOREST) if ((p.x - f.x) * (p.x - f.x) + (p.z - f.z) * (p.z - f.z) < f.r * f.r * 0.85) return true; return false; }
const smokes = [];
function smokeBetween(a, b) {
  let k = 0;
  for (const s of smokes) {
    if (s.dens < 0.25) continue;
    const c = _v.set(s.pos.x, s.pos.y + s.r * 0.35, s.pos.z);
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dy * dy + dz * dz;
    let t = L2 > 0 ? ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / L2 : 0; t = clamp(t, 0, 1);
    const ex = a.x + dx * t - c.x, ey = a.y + dy * t - c.y, ez = a.z + dz * t - c.z;
    if (ex * ex + ey * ey + ez * ez < s.r * s.r * 0.6) k = Math.max(k, s.dens);
  }
  return k;
}
// прямая видимость: рельеф, брустверы, укрытия; лес и дым — отдельно (влияют на обнаружение)
function los(a, b, s1, s2) {
  const L = a.distanceTo(b);
  const x0 = Math.min(a.x, b.x) - 8, x1 = Math.max(a.x, b.x) + 8, z0 = Math.min(a.z, b.z) - 8, z1 = Math.max(a.z, b.z) + 8;
  // рельеф — первым: дешевле всего и чаще всего закрывает
  const n = Math.min(14, 3 + Math.floor(L / 60));
  for (let i = 1; i < n; i++) { const f = i / n; if (lerp(a.y, b.y, f) < terrainG(lerp(a.x, b.x, f), lerp(a.z, b.z, f)) + (PITS.length && (i === 1 || i === n - 1) ? 0.02 : 0.2)) return false; }
  if (PITS.length && SS.pitSeg(a, b) != null) return false;
  if (SG.dirty || SG.sig !== covers.length * 100003 + parapets.length) sgBuild();
  { const q = ++SG.q, dx = b.x - a.x, dz = b.z - a.z, m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (SG.cell * 0.5))); let lk = null;
    for (let i = 0; i <= m; i++) {
      const k = Math.floor((a.x + dx * i / m) / SG.cell) * 100003 + Math.floor((a.z + dz * i / m) / SG.cell); if (k === lk) continue; lk = k;
      const arr = SG.map.get(k); if (!arr) continue;
      for (const bx of arr) { if (bx._q === q) continue; bx._q = q; const t = segBox(bx, a, b); if (t != null && t * L > 1.2 && (1 - t) * L > (bx._par ? 1.2 : 1.5)) return false; }
    } }
  { const ot = SS.obstHit(a, b); if (ot != null && ot * L > 1.2 && (1 - ot) * L > 1.2) return false; }
  for (const v of VEH) { if (v === s1 || v === s2 || v.pos.x < x0 || v.pos.x > x1 || v.pos.z < z0 || v.pos.z > z1) continue; const t = segBox(v.boxes[0], a, b); if (t != null && t * L > 1.2 && (1 - t) * L > 1.5) return false; }
  return true;
}
function coveredFrom(pos, blast) {
  if (PITS.length) { const p = SS.pitAt(pos.x, pos.z); if (p) return !SS.pitAt(blast.x, blast.z, 0.1); }
  for (const pp of parapets) {
    const lx = (pos.x - pp.c.x) * pp.u.x + (pos.z - pp.c.z) * pp.u.z, lz = (pos.x - pp.c.x) * pp.n.x + (pos.z - pp.c.z) * pp.n.z;
    if (Math.abs(lx) <= pp.L + 0.5 && lz > 0.6 && lz < 3.2) return ((blast.x - pp.c.x) * pp.n.x + (blast.z - pp.c.z) * pp.n.z) < -0.9;
  }
  return false;
}
function inTrench(pos) {
  if (PITS.length && SS.pitAt(pos.x, pos.z)) return true;
  for (const pp of parapets) {
    const lx = (pos.x - pp.c.x) * pp.u.x + (pos.z - pp.c.z) * pp.u.z, lz = (pos.x - pp.c.x) * pp.n.x + (pos.z - pp.c.z) * pp.n.z;
    if (Math.abs(lx) <= pp.L + 0.4 && lz > 0.6 && lz < 3.2) return true;
  }
  return false;
}
function climbY(x, z) {
  if (ELEV.length) { const e = elevY(x, z); if (e) return e; }
  for (const pp of parapets) {
    if (Math.abs(z - pp.c.z) > 4 || Math.abs(x - pp.c.x) > pp.L + 4) continue;
    const lx = (x - pp.c.x) * pp.u.x + (z - pp.c.z) * pp.u.z, lz = (x - pp.c.x) * pp.n.x + (z - pp.c.z) * pp.n.z;
    if (Math.abs(lx) <= pp.L && Math.abs(lz) < 1.2) return PH * Math.cos(lz / 1.2 * Math.PI / 2);
  }
  return 0;
}
HOOK.climbY = (x, z) => (B.active ? climbY(x, z) : 0);
// перелезть через низкую стенку перед игроком: куда и какой высоты; null — нечего или нельзя
const VLT_H = 1.35, VLT_W = 1.3;
HOOK.pitFree = (x, z) => !solidAt(x, z, 0.3) && !VEH.some((v) => Math.hypot(v.pos.x - x, v.pos.z - z) < v.K.len / 2 + 0.2);
HOOK.vault = function (dx, dz, run) {
  if (PITS.length && SS.pitAt(P.x, P.z)) return SS.pitExit(dx, dz);
  if (!B.active || !PL.alive || PL.downed || PL.robot || B.veh || B.mounted || B.mortarMode || B.drag || (B.pElev || 0) > 0.3 || (HOOK.limp || 0) >= 2) return null;
  let best = null, bd = run ? 0.8 : 1.2;   // места у стенки — в метре от неё
  for (const s of SOLID) {
    if (s.elev || !(s.h <= VLT_H)) continue;
    const rx = P.x - s.c.x, rz = P.z - s.c.z; if (Math.abs(rx) + Math.abs(rz) > (s.hx + s.hz + 1.2) * 1.5) continue;
    const lx = rx * s.u.x + rz * s.u.z, lz = rx * s.n.x + rz * s.n.z, ax = Math.abs(lx) - s.hx, az = Math.abs(lz) - s.hz;
    let e, l, w, gap; if (az >= ax) { if (ax > 0) continue; e = s.n; l = lz; w = s.hz; gap = az; } else { if (az > 0) continue; e = s.u; l = lx; w = s.hx; gap = ax; }
    const sg = l < 0 ? -1 : 1; if (gap > bd || w * 2 > VLT_W || (dx * e.x + dz * e.z) * sg > -0.6) continue;
    const go = Math.abs(l) + w + 0.42, x = P.x - e.x * sg * go, z = P.z - e.z * sg * go;
    if (Math.abs(terrainH(x, z) - terrainH(P.x, P.z)) > 1.1) continue;
    bd = gap; best = { x, z, h: s.h, s };
  }
  if (!best) return null;
  for (const s of SOLID) {   // за стенкой должно быть свободно, а над ней — не сплошная стена
    if (s === best.s) continue;
    for (const k of s.h <= VLT_H ? [1] : [0.5, 1]) { const x = lerp(P.x, best.x, k) - s.c.x, z = lerp(P.z, best.z, k) - s.c.z; if (Math.abs(x * s.u.x + z * s.u.z) < s.hx + 0.3 && Math.abs(x * s.n.x + z * s.n.z) < s.hz + 0.3) return null; }
  }
  for (const v of VEH) if (Math.hypot(v.pos.x - best.x, v.pos.z - best.z) < v.K.len / 2 + 0.3) return null;
  return best;
};


/* ================= модели ================= */
const PT = {};
const MAXH = 210, MAXR = 110;
const unitMat = SS.matPatch(LIT({ vertexColors: true }));
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
function defPart(key, geo, mult, glow) {
  const max = (key[0] === 'h' ? MAXH : MAXR) * (mult || 1);
  const m = new THREE.InstancedMesh(geo, glow ? glowMat : unitMat, max);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  m.frustumCulled = false; m.count = 0; m.castShadow = SHD && !glow;
  scene.add(m);
  PT[key] = { mesh: m, n: 0, max, geo };
}
const HC = { uni: 0x5d6b40, uniD: 0x4c5834, vest: 0x3d4630, pouch: 0x4a5538, skin: 0xc79c7a, helm: 0x4d5733, boot: 0x2a2622, glove: 0x2f2e29, pack: 0x56603f, metal: 0x1f201f, wood: 0x4a2e22 };
defPart('h_pelvis_l', merge([BX(0.34, 0.2, 0.22, 0, 0, 0, HC.uniD), BX(0.36, 0.05, 0.24, 0, 0.09, 0, 0x2b2b25), BX(0.07, 0.09, 0.05, 0.13, 0.02, -0.12, HC.pouch), BX(0.07, 0.09, 0.05, -0.13, 0.02, -0.12, HC.pouch)]));
defPart('h_torso_l', merge([BX(0.36, 0.26, 0.2, 0, 0.12, 0, HC.uni), BX(0.4, 0.28, 0.22, 0, 0.38, 0, HC.uni), BX(0.42, 0.36, 0.28, 0, 0.32, 0, HC.vest), BX(0.09, 0.11, 0.06, -0.12, 0.22, -0.17, HC.pouch), BX(0.09, 0.11, 0.06, 0, 0.22, -0.17, HC.pouch), BX(0.09, 0.11, 0.06, 0.12, 0.22, -0.17, HC.pouch),
  BX(0.22, 0.06, 0.2, 0, 0.53, 0, HC.vest), BX(0.32, 0.36, 0.15, 0, 0.32, 0.21, HC.pack), BX(0.3, 0.08, 0.17, 0, 0.52, 0.21, 0x4a5236), CY(0.006, 0.006, 0.45, 0.1, 0.64, 0.25, 0x111111), BX(0.14, 0.1, 0.08, -0.16, 0.12, 0.13, HC.pouch)]));
defPart('h_head_l', merge([BX(0.09, 0.08, 0.09, 0, 0.02, 0, HC.skin), BX(0.16, 0.2, 0.18, 0, 0.13, 0, HC.skin), BX(0.03, 0.04, 0.03, 0, 0.11, -0.1, 0xb8896a), HS(0.14, 0, 0.16, 0, HC.helm, 1, 0.95, 1.05),
  BX(0.29, 0.03, 0.29, 0, 0.16, 0, HC.helm), BX(0.17, 0.035, 0.03, 0, 0.215, -0.13, 0x222222), BX(0.15, 0.025, 0.02, 0, 0.16, -0.095, 0x2a1f18), BX(0.04, 0.05, 0.06, 0.12, 0.2, -0.06, 0x1a1a1a)]));
defPart('h_uarm_l', merge([BX(0.1, 0.3, 0.11, 0, -0.15, 0, HC.uni), BX(0.115, 0.09, 0.125, 0, -0.03, 0, HC.vest)]), 2);
defPart('h_farm_l', merge([BX(0.09, 0.26, 0.1, 0, -0.13, 0, HC.uni), BX(0.08, 0.09, 0.09, 0, -0.3, 0, HC.glove)]), 2);
defPart('h_thigh_l', merge([BX(0.15, 0.45, 0.16, 0, -0.23, 0, HC.uniD), BX(0.04, 0.12, 0.11, 0.09, -0.25, 0, HC.pouch)]), 2);
defPart('h_shin_l', merge([BX(0.13, 0.42, 0.14, 0, -0.21, 0, HC.uniD), BX(0.12, 0.1, 0.04, 0, -0.03, -0.08, 0x2b2b25), BX(0.13, 0.1, 0.27, 0, -0.43, -0.05, HC.boot)]), 2);

// ---------- детальные модели (low-poly, вблизи) ----------
function PR(g, c, t, s, r) { if (s) g.scale(s[0], s[1], s[2]); if (r) { if (r[0]) g.rotateX(r[0]); if (r[1]) g.rotateY(r[1]); if (r[2]) g.rotateZ(r[2]); } g.translate(t[0], t[1], t[2]); return [g, c]; }
const gC = (r1, r2, h, seg) => new THREE.CylinderGeometry(r1, r2, h, seg || 8);
const gS = (r, w, hh) => new THREE.SphereGeometry(r, w || 8, hh || 6);
const gB = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const gHelm = (r) => new THREE.SphereGeometry(r, 12, 6, 0, TAU, 0, Math.PI * 0.56);
// ===== солдаты: детальные модели (вблизи) — v2 =====
const CM = { a: 0x4b5534, b: 0x6e7a4c, c: 0x3b4128, d: 0x7d7a55 };   // пятна камуфляжа
// камуфляжные пятна на цилиндрической поверхности радиуса rx×rz: [угол, высота, ширина, высота пятна, цвет]
function camo(rx, rz, y0, spots) { return spots.map(([a, y, w, h, c]) => { const g = gB(w, h, 0.012); g.rotateY(-a); g.translate(Math.sin(a) * rx, y0 + y, -Math.cos(a) * rz); return [g, c]; }); }
defPart('h_pelvis', merge([
  PR(gC(0.15, 0.14, 0.2, 10), HC.uniD, [0, -0.01, 0], [1.15, 1, 0.82]), PR(gB(0.2, 0.1, 0.14), HC.uniD, [0, -0.1, 0]),
  PR(gC(0.165, 0.165, 0.05, 12), 0x2b2b25, [0, 0.085, 0], [1.15, 1, 0.84]), PR(gB(0.065, 0.05, 0.02), 0x8a8270, [0, 0.085, -0.142]),   // ремень, пряжка
  PR(gB(0.08, 0.1, 0.06), HC.pouch, [0.16, 0.01, -0.07]), PR(gB(0.08, 0.1, 0.06), HC.pouch, [-0.16, 0.01, -0.07]),                   // подсумки
  PR(gB(0.05, 0.14, 0.09), 0x22221e, [0.19, -0.04, 0.03]), PR(gB(0.03, 0.05, 0.05), 0x161614, [0.19, 0.04, 0.0]),                    // кобура
  PR(gC(0.035, 0.035, 0.12, 8), 0x4a4a3a, [-0.17, 0.0, 0.08]), PR(gB(0.16, 0.12, 0.07), HC.pouch, [0, -0.02, 0.15]),                  // граната, сброс
  ...camo(0.17, 0.12, -0.06, [[0.4, 0, 0.07, 0.05, CM.a], [-0.9, 0.02, 0.06, 0.04, CM.c], [2.6, -0.01, 0.08, 0.05, CM.b]]),
]));
// бронежилет-плитоноска: плиты, камербанд, подсумки с магазинами, рация
const vestParts = (col, pouch) => [
  PR(gB(0.33, 0.3, 0.05), col, [0, 0.36, -0.13]), PR(gB(0.3, 0.27, 0.04), col, [0, 0.37, 0.13]),                                     // плиты
  PR(gB(0.05, 0.17, 0.25), col, [-0.17, 0.28, 0]), PR(gB(0.05, 0.17, 0.25), col, [0.17, 0.28, 0]),                                    // камербанд
  PR(gB(0.07, 0.05, 0.27), col, [-0.11, 0.53, 0]), PR(gB(0.07, 0.05, 0.27), col, [0.11, 0.53, 0]),                                    // лямки
  PR(gB(0.09, 0.045, 0.02), col, [-0.11, 0.54, -0.14]), PR(gB(0.09, 0.045, 0.02), col, [0.11, 0.54, -0.14]),
  ...[-0.1, 0, 0.1].flatMap((x) => [PR(gB(0.075, 0.12, 0.055), pouch, [x, 0.27, -0.18]), PR(gB(0.05, 0.05, 0.03), 0x2a2620, [x, 0.35, -0.18], null, [0.15, 0, 0])]),   // подсумки + магазины
  PR(gB(0.1, 0.07, 0.035), pouch, [-0.09, 0.44, -0.165]), PR(gB(0.06, 0.09, 0.04), 0x222222, [0.11, 0.45, -0.165]),                 // админка, рация
  PR(gC(0.004, 0.004, 0.28, 4), 0x111111, [0.13, 0.63, -0.16]),
  PR(gB(0.08, 0.1, 0.05), pouch, [-0.19, 0.22, -0.06]), PR(gB(0.06, 0.08, 0.05), pouch, [0.19, 0.22, -0.06]),                        // боковые
];
const torsoCore = (c) => [
  PR(gC(0.15, 0.16, 0.27, 10), c, [0, 0.135, 0], [1.12, 1, 0.74]), PR(gC(0.2, 0.155, 0.3, 10), c, [0, 0.4, 0], [1.08, 1, 0.7]),
  PR(gS(0.1, 10, 8), c, [-0.21, 0.51, 0], [1, 0.78, 1]), PR(gS(0.1, 10, 8), c, [0.21, 0.51, 0], [1, 0.78, 1]),
  PR(gC(0.055, 0.062, 0.1, 8), HC.skin, [0, 0.6, 0]), PR(gC(0.08, 0.072, 0.05, 10), c, [0, 0.56, 0]),                                 // шея, воротник
  ...camo(0.2, 0.15, 0.1, [[1.6, 0.05, 0.07, 0.08, CM.a], [-1.6, 0.12, 0.06, 0.07, CM.c], [2.9, 0.08, 0.09, 0.06, CM.b]]),
];
defPart('h_torso', merge([...torsoCore(HC.uni), ...vestParts(HC.vest, HC.pouch),
  PR(gB(0.29, 0.33, 0.13), HC.pack, [0, 0.34, 0.225]), PR(gB(0.25, 0.12, 0.06), 0x4a5236, [0, 0.24, 0.3]),                          // рюкзак
  PR(gC(0.055, 0.055, 0.3, 8), 0x6a6650, [0, 0.54, 0.22], null, [0, 0, Math.PI / 2]), PR(gB(0.03, 0.3, 0.02), 0x2b2b25, [-0.09, 0.36, 0.295]), PR(gB(0.03, 0.3, 0.02), 0x2b2b25, [0.09, 0.36, 0.295]),
  PR(gC(0.006, 0.006, 0.45, 4), 0x111111, [0.1, 0.65, 0.27]),
]));
// без рюкзака: гидратор
defPart('h_torso2', merge([...torsoCore(HC.uni), ...vestParts(0x4b5233, 0x56603d),
  PR(gB(0.17, 0.26, 0.06), 0x3d4630, [0, 0.36, 0.17]), PR(gC(0.008, 0.008, 0.3, 4), 0x222222, [0.12, 0.45, -0.05], null, [0.3, 0, 0.2]),
]));
// «горка»: куртка песочного оттенка, капюшон за спиной
defPart('h_torso3', merge([...torsoCore(0x6b6a4a), ...vestParts(HC.vest, HC.pouch),
  PR(gS(0.12, 8, 6), 0x5f5e42, [0, 0.55, 0.11], [1.1, 0.7, 0.8]), PR(gB(0.26, 0.28, 0.12), HC.pack, [0, 0.33, 0.21]),
]));
// голова: лицо с бровями, носом, скулами и подбородком
const headBase = [
  PR(gS(0.1, 12, 10), HC.skin, [0, 0.12, -0.005], [0.93, 1.12, 1.02]), PR(gB(0.11, 0.05, 0.07), HC.skin, [0, 0.045, -0.045]),            // череп, челюсть
  PR(gB(0.03, 0.05, 0.035), 0xb8896a, [0, 0.11, -0.105], null, [-0.15, 0, 0]), PR(gB(0.02, 0.012, 0.015), 0x9a6f55, [0, 0.087, -0.118]),   // нос
  PR(gB(0.034, 0.012, 0.008), 0x1a1612, [-0.035, 0.143, -0.097]), PR(gB(0.034, 0.012, 0.008), 0x1a1612, [0.035, 0.143, -0.097]),      // глаза
  PR(gB(0.04, 0.01, 0.012), 0x3a2a1c, [-0.035, 0.16, -0.098]), PR(gB(0.04, 0.01, 0.012), 0x3a2a1c, [0.035, 0.16, -0.098]),            // брови
  PR(gB(0.045, 0.01, 0.008), 0x7a4e3c, [0, 0.067, -0.098]), PR(gB(0.04, 0.04, 0.03), 0xbd9070, [-0.06, 0.1, -0.08]), PR(gB(0.04, 0.04, 0.03), 0xbd9070, [0.06, 0.1, -0.08]),   // рот, скулы
  PR(gB(0.02, 0.045, 0.035), HC.skin, [-0.098, 0.12, 0]), PR(gB(0.02, 0.045, 0.035), HC.skin, [0.098, 0.12, 0]),                       // уши
];
const helmet = (c, cover) => [
  PR(gHelm(0.142), c, [0, 0.14, 0.005], [1, 0.95, 1.08]), PR(gC(0.145, 0.152, 0.025, 14), c, [0, 0.14, 0.005], [1, 1, 1.08]),
  PR(gC(0.143, 0.143, 0.022, 14), cover, [0, 0.19, 0.005], [1, 1, 1.06]),                                                              // резинка кавера
  PR(gB(0.05, 0.045, 0.025), 0x1a1a1a, [0, 0.21, -0.14]), PR(gB(0.018, 0.05, 0.08), 0x262626, [-0.142, 0.17, 0]), PR(gB(0.018, 0.05, 0.08), 0x262626, [0.142, 0.17, 0]),   // крепление ПНВ, рельсы
  PR(gB(0.012, 0.1, 0.012), 0x2a2a22, [-0.085, 0.085, -0.055], null, [0, 0, 0.25]), PR(gB(0.012, 0.1, 0.012), 0x2a2a22, [0.085, 0.085, -0.055], null, [0, 0, -0.25]),   // ремешок
];
defPart('h_head', merge(headBase.map(([g, c]) => [g.clone(), c]).concat(helmet(HC.helm, 0x3a3a2a), [
  PR(gB(0.17, 0.035, 0.03), 0x222222, [0, 0.215, -0.12]), PR(gB(0.04, 0.05, 0.05), 0x1a1a1a, [0.13, 0.19, -0.05]),                      // очки на шлеме, фонарь
])));
defPart('h_head2', merge(headBase.map(([g, c]) => [g.clone(), c]).concat(helmet(0x6b6a4f, 0x4d4c38), [
  PR(gB(0.2, 0.04, 0.05), 0x1c1c1c, [0, 0.165, -0.1]), PR(gB(0.07, 0.035, 0.012), 0x5a7a8a, [-0.04, 0.165, -0.127]), PR(gB(0.07, 0.035, 0.012), 0x5a7a8a, [0.04, 0.165, -0.127]),   // очки на глазах
])));
defPart('h_head3', merge([PR(gS(0.104, 12, 10), 0x2a2b26, [0, 0.12, -0.005], [0.95, 1.14, 1.04]), PR(gB(0.1, 0.03, 0.012), HC.skin, [0, 0.145, -0.1]),   // балаклава
  PR(gB(0.034, 0.012, 0.01), 0x1a1612, [-0.033, 0.146, -0.107]), PR(gB(0.034, 0.012, 0.01), 0x1a1612, [0.033, 0.146, -0.107]),
  PR(new THREE.SphereGeometry(0.117, 12, 6, 0, TAU, 0, Math.PI * 0.5), 0x3e4a2c, [0, 0.165, 0], [1, 0.7, 1.05]), PR(gB(0.17, 0.015, 0.11), 0x3e4a2c, [0, 0.17, -0.12]),   // кепи
  PR(gB(0.05, 0.03, 0.01), 0x8a8a70, [0, 0.2, -0.118]),
]));
// руки: рукав с карманом и шевроном, налокотник; перчатка
defPart('h_uarm', merge([PR(gS(0.072, 10, 8), HC.uni, [0, -0.01, 0]), PR(gC(0.06, 0.05, 0.3, 10), HC.uni, [0, -0.15, 0]),
  PR(gB(0.03, 0.08, 0.06), 0x55603b, [-0.058, -0.09, 0]), PR(gB(0.012, 0.035, 0.045), 0x8a2a20, [-0.062, -0.05, 0]),               // карман, шеврон
  PR(gS(0.05, 8, 6), 0x2b2b25, [0, -0.3, 0.01], [1, 0.8, 1]), PR(gB(0.065, 0.06, 0.03), 0x2b2b25, [0, -0.29, 0.045]),                // налокотник
  ...camo(0.058, 0.058, -0.1, [[1.2, 0, 0.04, 0.06, CM.a], [-2, -0.06, 0.035, 0.05, CM.c]]),
]), 2);
defPart('h_farm', merge([PR(gC(0.05, 0.042, 0.26, 10), HC.uni, [0, -0.13, 0]), PR(gC(0.047, 0.047, 0.05, 10), HC.uniD, [0, -0.235, 0]),
  PR(gB(0.065, 0.075, 0.085), HC.glove, [0, -0.295, -0.005]), PR(gB(0.06, 0.03, 0.07), HC.glove, [0, -0.345, -0.02], null, [0.5, 0, 0]),   // ладонь, пальцы
  PR(gB(0.02, 0.05, 0.03), HC.glove, [-0.04, -0.29, -0.035]), PR(gB(0.066, 0.015, 0.06), 0x1a1a18, [0, -0.27, -0.01]),
  ...camo(0.048, 0.048, -0.12, [[0.6, 0, 0.035, 0.05, CM.b]]),
]), 2);
// ноги: карман, наколенник, камуфляж; ботинок со шнуровкой и каблуком
defPart('h_thigh', merge([PR(gC(0.09, 0.067, 0.46, 10), HC.uniD, [0, -0.23, 0], [1, 1, 1.05]), PR(gB(0.04, 0.13, 0.11), HC.pouch, [0.088, -0.24, 0]),
  PR(gB(0.035, 0.02, 0.1), 0x3d4630, [0.09, -0.17, 0]),
  PR(gS(0.07, 8, 6), 0x2b2b25, [0, -0.45, -0.045], [1.05, 1, 0.65]), PR(gB(0.1, 0.09, 0.035), 0x22221e, [0, -0.45, -0.07]),          // наколенник
  ...camo(0.085, 0.09, -0.25, [[0.5, 0.05, 0.05, 0.09, CM.a], [-0.7, -0.05, 0.05, 0.07, CM.c], [2.8, 0, 0.06, 0.08, CM.b]]),
]), 2);
defPart('h_shin', merge([PR(gC(0.067, 0.05, 0.36, 10), HC.uniD, [0, -0.18, 0]), PR(gC(0.064, 0.07, 0.1, 10), HC.boot, [0, -0.37, 0]),
  PR(gB(0.11, 0.1, 0.25), HC.boot, [0, -0.44, -0.05]), PR(gB(0.12, 0.03, 0.28), 0x161412, [0, -0.495, -0.05]), PR(gB(0.11, 0.035, 0.07), 0x161412, [0, -0.49, 0.06]),   // подошва, каблук
  PR(gB(0.1, 0.03, 0.06), HC.boot, [0, -0.42, -0.17], null, [0.4, 0, 0]), ...[0, 1, 2].map((i) => PR(gB(0.07, 0.008, 0.012), 0x5a5040, [0, -0.33 - i * 0.03, -0.072])),   // носок, шнуровка
  ...camo(0.065, 0.065, -0.15, [[0.3, 0, 0.04, 0.07, CM.a], [3.0, 0.03, 0.04, 0.06, CM.c]]),
]), 2);
// ===== оружие =====
const AKM = 0x1c1d1c, AKW = 0x5a3424;
defPart('h_ak', merge([
  PR(gB(0.05, 0.075, 0.36), AKM, [0, 0, -0.2]), PR(gB(0.044, 0.02, 0.3), 0x252625, [0, 0.045, -0.18]),                               // ствольная коробка, крышка
  PR(gB(0.045, 0.07, 0.22), AKW, [0, -0.02, 0.1], null, [0.08, 0, 0]), PR(gB(0.04, 0.11, 0.05), AKW, [0, -0.05, 0.2]),               // приклад
  PR(gB(0.055, 0.055, 0.17), AKW, [0, -0.008, -0.45]), PR(gB(0.045, 0.03, 0.14), AKW, [0, 0.04, -0.43]),                              // цевьё, накладка
  PR(gC(0.009, 0.009, 0.12, 6), 0x2a2a2a, [0, 0.03, -0.38], null, [Math.PI / 2, 0, 0]),                                               // газовая трубка
  PR(gC(0.011, 0.011, 0.3, 8), AKM, [0, 0.01, -0.66], null, [Math.PI / 2, 0, 0]), PR(gC(0.016, 0.016, 0.07, 8), AKM, [0, 0.01, -0.83], null, [Math.PI / 2, 0, 0]),   // ствол, ДТК
  PR(gB(0.012, 0.045, 0.012), AKM, [0, 0.04, -0.6]), PR(gB(0.02, 0.022, 0.03), AKM, [0, 0.055, -0.3]),                               // мушка, целик
  PR(gB(0.038, 0.1, 0.045), 0x2b2522, [0, -0.08, -0.06], null, [0.35, 0, 0]),                                                          // пистолетная рукоять
  PR(gB(0.035, 0.09, 0.06), 0x3a2a20, [0, -0.08, -0.24], null, [0.18, 0, 0]), PR(gB(0.035, 0.08, 0.058), 0x3a2a20, [0, -0.16, -0.21], null, [0.45, 0, 0]),   // изогнутый магазин
  PR(gB(0.01, 0.03, 0.05), AKM, [0, -0.035, -0.13]),                                                                                    // спуск
]));
defPart('h_pkm', merge([
  PR(gB(0.06, 0.09, 0.42), AKM, [0, 0, -0.22]), PR(gB(0.05, 0.09, 0.28), 0x2a2a28, [0, -0.02, 0.1]), PR(gB(0.03, 0.06, 0.1), 0x2a2a28, [0, -0.06, 0.2]),   // коробка, рамочный приклад
  PR(gC(0.015, 0.015, 0.46, 8), AKM, [0, 0.01, -0.66], null, [Math.PI / 2, 0, 0]), PR(gC(0.02, 0.017, 0.07, 8), AKM, [0, 0.01, -0.9], null, [Math.PI / 2, 0, 0]),   // ствол, пламегаситель
  PR(gB(0.06, 0.03, 0.06), AKM, [0, 0.06, -0.42]), PR(gC(0.008, 0.008, 0.12, 6), 0x222222, [0, 0.09, -0.42], null, [0, 0, Math.PI / 2]),   // ручка переноски
  PR(gB(0.1, 0.11, 0.12), 0x3d4a2c, [0.03, -0.12, -0.2]), PR(gB(0.02, 0.03, 0.1), 0xb08a40, [-0.04, -0.04, -0.2], null, [0, 0, 0.4]),   // короб, лента
  PR(gB(0.04, 0.1, 0.045), 0x2b2522, [0, -0.08, -0.05], null, [0.3, 0, 0]),
  PR(gB(0.012, 0.22, 0.012), AKM, [-0.03, -0.06, -0.74], null, [-1.3, 0, 0]), PR(gB(0.012, 0.22, 0.012), AKM, [0.03, -0.06, -0.74], null, [-1.3, 0, 0]),   // сошки сложены
]));
defPart('h_svd', merge([
  PR(gB(0.045, 0.07, 0.4), AKM, [0, 0, -0.2]), PR(gB(0.04, 0.035, 0.32), AKW, [0, 0.03, 0.1]), PR(gB(0.04, 0.035, 0.3), AKW, [0, -0.06, 0.11], null, [-0.12, 0, 0]),   // рамочный приклад
  PR(gB(0.035, 0.12, 0.03), AKW, [0, -0.01, 0.24]), PR(gB(0.05, 0.05, 0.24), AKW, [0, 0, -0.5]),
  PR(gC(0.01, 0.01, 0.46, 8), AKM, [0, 0.01, -0.84], null, [Math.PI / 2, 0, 0]), PR(gC(0.014, 0.014, 0.06, 8), AKM, [0, 0.01, -1.08], null, [Math.PI / 2, 0, 0]),
  PR(gC(0.019, 0.019, 0.22, 10), 0x141414, [-0.03, 0.085, -0.17], null, [Math.PI / 2, 0, 0]), PR(gC(0.026, 0.02, 0.05, 10), 0x141414, [-0.03, 0.085, -0.3], null, [Math.PI / 2, 0, 0]),   // ПСО
  PR(gC(0.024, 0.019, 0.05, 10), 0x141414, [-0.03, 0.085, -0.04], null, [Math.PI / 2, 0, 0]), PR(gB(0.03, 0.04, 0.1), 0x1c1c1c, [-0.02, 0.05, -0.17]),
  PR(gB(0.035, 0.1, 0.06), 0x2a2a2a, [0, -0.08, -0.22], null, [0.15, 0, 0]), PR(gB(0.034, 0.09, 0.04), 0x2b2522, [0, -0.07, -0.04], null, [0.3, 0, 0]),
]));
defPart('h_rpg', merge([
  PR(gC(0.04, 0.04, 1.0, 10), 0x4b5636, [0, 0, -0.1], null, [Math.PI / 2, 0, 0]), PR(gC(0.05, 0.045, 0.06, 10), 0x2f3524, [0, 0, 0.38], null, [Math.PI / 2, 0, 0]),   // труба, раструб
  PR(gC(0.022, 0.03, 0.18, 10), 0x55633b, [0, 0, -0.66], null, [Math.PI / 2, 0, 0]), PR(gC(0.045, 0.085, 0.2, 12), 0x55633b, [0, 0, -0.84], null, [Math.PI / 2, 0, 0]),   // выстрел
  PR(gC(0.01, 0.045, 0.16, 12), 0x55633b, [0, 0, -1.02], null, [Math.PI / 2, 0, 0]), PR(gC(0.005, 0.005, 0.04, 6), 0x222222, [0, 0, -1.12], null, [Math.PI / 2, 0, 0]),
  PR(gB(0.03, 0.1, 0.04), 0x1a1a1a, [0, -0.07, -0.05], null, [0.3, 0, 0]), PR(gB(0.03, 0.09, 0.04), 0x1a1a1a, [0, -0.07, -0.3], null, [0.2, 0, 0]),   // рукояти
  PR(gB(0.03, 0.05, 0.12), 0x1c1c1c, [-0.06, 0.04, -0.15]), PR(gC(0.014, 0.014, 0.04, 8), 0x111111, [-0.06, 0.05, -0.08], null, [Math.PI / 2, 0, 0]),   // ПГО-7
  PR(gB(0.11, 0.025, 0.03), 0x6b4a30, [0, 0.045, 0.1]),                                                                                 // теплозащитная накладка
]));
defPart('h_medbag', merge([BX(0.22, 0.2, 0.12, 0, 0, 0, 0xd8d4c8), BX(0.06, 0.14, 0.01, 0, 0, -0.065, 0xb3261e), BX(0.14, 0.05, 0.01, 0, 0, -0.066, 0xb3261e)]));
const RC = { ar: 0x7d858e, dk: 0x474d55, lt: 0xa6adb4, jt: 0x24272c, ac: 0xb03020 };
defPart('r_pelvis', merge([BX(0.48, 0.24, 0.32, 0, 0, 0, RC.dk), BX(0.18, 0.24, 0.06, -0.14, -0.09, -0.18, RC.ar), BX(0.18, 0.24, 0.06, 0.14, -0.09, -0.18, RC.ar), BX(0.4, 0.08, 0.28, 0, 0.14, 0, RC.jt)]));
defPart('r_torso', merge([BX(0.5, 0.36, 0.34, 0, 0.18, 0, RC.jt), BX(0.7, 0.42, 0.44, 0, 0.5, 0, RC.ar), BX(0.6, 0.32, 0.09, 0, 0.5, -0.25, RC.lt, 0.12), BX(0.44, 0.44, 0.24, 0, 0.42, 0.32, RC.dk),
  BX(0.07, 0.3, 0.05, -0.12, 0.42, 0.45, RC.jt), BX(0.07, 0.3, 0.05, 0.12, 0.42, 0.45, RC.jt), BX(0.28, 0.1, 0.28, 0, 0.74, 0, RC.jt), BX(0.04, 0.24, 0.02, -0.18, 0.5, -0.3, RC.ac), BX(0.04, 0.24, 0.02, 0.18, 0.5, -0.3, RC.ac),
  CY(0.01, 0.01, 0.55, -0.2, 0.98, 0.36, RC.jt), BX(0.5, 0.06, 0.3, 0, 0.0, 0, RC.ar)]));
defPart('r_head', merge([BX(0.26, 0.2, 0.3, 0, 0.11, 0.02, RC.ar), BX(0.3, 0.06, 0.34, 0, 0.23, 0.02, RC.dk), BX(0.2, 0.1, 0.2, 0, 0.0, -0.08, RC.dk), BX(0.05, 0.14, 0.16, -0.16, 0.12, 0.02, RC.jt), BX(0.05, 0.14, 0.16, 0.16, 0.12, 0.02, RC.jt), BX(0.08, 0.05, 0.2, 0, 0.28, 0.06, RC.lt)]));
defPart('r_joint', merge([PR(gS(0.1, 8, 6), RC.jt, [0, 0, 0]), PR(gC(0.035, 0.035, 0.5, 6), RC.lt, [0, -0.22, 0.12], null, [0.12, 0, 0])]), 6);
defPart('r_spine', merge([PR(gC(0.11, 0.13, 0.32, 8), RC.jt, [0, 0.18, 0.02]), ...[0, 1, 2].map((i) => PR(gC(0.16, 0.16, 0.035, 8), RC.dk, [0, 0.07 + i * 0.1, 0.02], [1.3, 1, 1]))]));
defPart('r_eye', merge([BX(0.22, 0.035, 0.02, 0, 0.13, -0.135, 0xff2a14), BX(0.04, 0.04, 0.02, 0.07, 0.04, -0.18, 0xff6a2a)]), 1, true);
defPart('r_pad', merge([BX(0.26, 0.16, 0.36, 0, 0.04, 0, RC.ar), BX(0.28, 0.04, 0.38, 0, -0.04, 0, RC.dk), BX(0.04, 0.05, 0.3, 0, 0.13, 0, RC.ac)]), 2);
defPart('r_uarm', merge([BX(0.14, 0.42, 0.14, 0, -0.22, 0, RC.dk), CY(0.025, 0.025, 0.32, 0.09, -0.22, 0, RC.lt), BX(0.16, 0.1, 0.16, 0, -0.42, 0, RC.jt)]), 2);
defPart('r_farm', merge([BX(0.15, 0.4, 0.15, 0, -0.2, 0, RC.ar), BX(0.1, 0.3, 0.04, 0, -0.2, -0.09, RC.lt), BX(0.13, 0.12, 0.12, 0, -0.44, 0, RC.jt)]), 2);
defPart('r_thigh', merge([BX(0.2, 0.54, 0.22, 0, -0.28, 0, RC.ar), BX(0.04, 0.32, 0.18, 0.12, -0.25, 0, RC.lt), BX(0.18, 0.12, 0.18, 0, -0.57, 0, RC.jt)]), 2);
defPart('r_shin', merge([BX(0.17, 0.52, 0.19, 0, -0.27, 0, RC.dk), BX(0.15, 0.38, 0.06, 0, -0.22, -0.11, RC.ar), CY(0.02, 0.02, 0.4, 0, -0.26, 0.11, RC.lt), BX(0.24, 0.09, 0.42, 0, -0.57, -0.08, RC.jt), BX(0.22, 0.06, 0.12, 0, -0.59, -0.32, RC.dk)]), 2);
defPart('r_rifle', merge([BX(0.1, 0.13, 0.75, 0, 0, -0.3, RC.dk), CY(0.026, 0.026, 0.45, 0, 0.02, -0.85, RC.jt, Math.PI / 2), BX(0.06, 0.2, 0.1, 0, -0.14, -0.2, RC.ar), BX(0.05, 0.06, 0.2, 0, 0.1, -0.2, RC.jt), BX(0.07, 0.07, 0.08, 0, 0.02, -1.08, RC.jt), BX(0.03, 0.03, 0.1, 0.06, 0.04, -0.6, 0x441010)]));
defPart('r_mg', merge([BX(0.15, 0.2, 0.9, 0, 0, -0.35, RC.dk), CY(0.05, 0.05, 0.6, 0, 0.02, -1.05, RC.jt, Math.PI / 2), BX(0.18, 0.22, 0.22, 0.13, -0.12, -0.2, RC.ar), BX(0.04, 0.04, 0.5, -0.08, 0.1, -0.5, RC.lt)]));
defPart('r_long', merge([BX(0.08, 0.12, 0.95, 0, 0, -0.35, RC.dk), CY(0.022, 0.022, 0.9, 0, 0.02, -1.25, RC.jt, Math.PI / 2), BX(0.06, 0.08, 0.32, 0, 0.12, -0.3, RC.jt), BX(0.05, 0.16, 0.08, 0, -0.12, -0.2, RC.ar)]));
defPart('r_pod', merge([BX(0.34, 0.3, 0.56, 0, 0, 0, RC.dk), BX(0.36, 0.04, 0.58, 0, 0.17, 0, RC.ac), ...[0, 1, 2, 3].map((i) => CY(0.05, 0.05, 0.03, -0.08 + (i % 2) * 0.16, -0.06 + Math.floor(i / 2) * 0.12, -0.29, 0x111111, Math.PI / 2))]));
defPart('r_smk', merge([CY(0.05, 0.05, 0.22, -0.08, 0, 0, RC.dk, 0.9), CY(0.05, 0.05, 0.22, 0.08, 0, 0, RC.dk, 0.9), BX(0.26, 0.06, 0.12, 0, -0.06, 0.05, RC.ar)]));
// хитбоксы: [cx, cy, cz, hx, hy, hz] в координатах сустава
const HB = {
  h_pelvis: [[0, -0.01, 0, 0.17, 0.1, 0.12], [0, -0.1, 0, 0.1, 0.06, 0.07]],
  h_torso: [[0, 0.4, 0, 0.21, 0.16, 0.16], [0, 0.135, 0, 0.17, 0.13, 0.13], [0, 0.6, 0, 0.06, 0.05, 0.06]],
  h_head: [[0, 0.12, -0.005, 0.095, 0.115, 0.105], [0, 0.18, 0.005, 0.14, 0.07, 0.15]],
  h_uarm: [0, -0.15, 0, 0.06, 0.165, 0.06], h_farm: [[0, -0.13, 0, 0.05, 0.14, 0.05], [0, -0.3, 0, 0.04, 0.05, 0.05]],
  h_thigh: [0, -0.23, 0, 0.088, 0.245, 0.092], h_shin: [[0, -0.2, 0, 0.066, 0.2, 0.068], [0, -0.44, -0.05, 0.06, 0.06, 0.13]],
  r_pelvis: [0, 0, 0, 0.25, 0.14, 0.17], r_torso: [[0, 0.5, 0.02, 0.36, 0.22, 0.24], [0, 0.18, 0.02, 0.18, 0.16, 0.14], [0, 0.42, 0.33, 0.22, 0.22, 0.12]], r_head: [0, 0.12, 0, 0.15, 0.14, 0.17], r_pad: [0, 0.03, 0, 0.14, 0.09, 0.19],
  r_uarm: [0, -0.22, 0, 0.09, 0.25, 0.09], r_farm: [0, -0.24, 0, 0.09, 0.26, 0.09], r_thigh: [0, -0.29, 0, 0.12, 0.32, 0.12], r_shin: [0, -0.3, -0.05, 0.12, 0.33, 0.19],
};
// часть тела: ключ модели, сустав, зона; hbs — список коробок-хитбоксов, hb — главная (для прицеливания)
function mkPart(key, o, zone) {
  const raw = HB[key] || HB[key.replace(/\d$/, '')] || null;
  const hbs = raw ? (Array.isArray(raw[0]) ? raw : [raw]) : null;
  const base = key.replace(/\d$/, '');
  return { key, o, zone, hb: hbs ? hbs[0] : null, hbs, lod: PT[key + '_l'] ? key + '_l' : PT[base + '_l'] ? base + '_l' : null };
}
function J(parent, x, y, z) { const o = new THREE.Object3D(); o.position.set(x, y, z); if (parent) parent.add(o); return o; }
const GUNKEY = { crew: 'h_ak', lead: 'h_ak', rifle: 'h_ak', medic: 'h_ak', mg: 'h_pkm', sniper: 'h_svd', rpg: 'h_rpg', hmg: 'h_ak', mortar: 'h_ak' };
function rigHuman(cls) {
  const root = J(null, 0, 0, 0); root.rotation.order = 'YXZ';
  const tilt = J(root, 0, 0, 0), hips = J(tilt, 0, 0.95, 0), torso = J(hips, 0, 0.1, 0), head = J(torso, 0, 0.58, 0);
  const shL = J(torso, -0.25, 0.5, 0), shR = J(torso, 0.25, 0.5, 0), faL = J(shL, 0, -0.3, 0), faR = J(shR, 0, -0.3, 0);
  const thL = J(hips, -0.1, -0.05, 0), thR = J(hips, 0.1, -0.05, 0), snL = J(thL, 0, -0.46, 0), snR = J(thR, 0, -0.46, 0);
  const gun = cls === 'rpg' ? J(torso, 0.16, 0.62, 0.05) : J(torso, 0.12, 0.36, -0.16); gun.userData.p0 = gun.position.clone();
  const P_ = mkPart;
  const hk = ['h_head', 'h_head', 'h_head2', 'h_head3'][(uid * 7 + 3) % 4], tk = cls === 'medic' || cls === 'lead' ? 'h_torso' : ['h_torso', 'h_torso2', 'h_torso3', 'h_torso'][(uid * 5 + 1) % 4];
  const parts = [P_('h_pelvis', hips, 'pelvis'), P_(tk, torso, 'torso'), P_(hk, head, 'head'), P_('h_uarm', shL, 'uarmL'), P_('h_uarm', shR, 'uarmR'),
    P_('h_farm', faL, 'farmL'), P_('h_farm', faR, 'farmR'), P_('h_thigh', thL, 'thighL'), P_('h_thigh', thR, 'thighR'), P_('h_shin', snL, 'shinL'), P_('h_shin', snR, 'shinR'), P_(GUNKEY[cls], gun, 'gun')];
  if (cls === 'medic') { const mb = J(hips, -0.2, 0.0, 0.08); parts.push(P_('h_medbag', mb, 'pelvis')); }
  return { root, tilt, hips, torso, head, shL, shR, faL, faR, thL, thR, snL, snR, gun, parts };
}
const RGUN = { assault: 'r_rifle', heavy: 'r_mg', rocket: 'r_rifle', scout: 'r_long', mortar: 'r_rifle' };
function rigRobot(cls) {
  const root = J(null, 0, 0, 0); root.rotation.order = 'YXZ';
  const tilt = J(root, 0, 0, 0), hips = J(tilt, 0, 1.2, 0), torso = J(hips, 0, 0.12, 0), head = J(torso, 0, 0.8, 0);
  const shL = J(torso, -0.46, 0.64, 0), shR = J(torso, 0.46, 0.64, 0), faL = J(shL, 0, -0.44, 0), faR = J(shR, 0, -0.44, 0);
  const thL = J(hips, -0.17, -0.06, 0), thR = J(hips, 0.17, -0.06, 0), snL = J(thL, 0, -0.58, 0), snR = J(thR, 0, -0.58, 0);
  const gun = J(torso, 0.22, 0.6, -0.4);
  if (cls === 'heavy') gun.scale.setScalar(1.15);
  const P_ = mkPart;
  const parts = [P_('r_pelvis', hips, 'pelvis'), P_('r_spine', torso, 'torso'), P_('r_joint', shL, 'uarmL'), P_('r_joint', shR, 'uarmR'), P_('r_joint', snL, 'shinL'), P_('r_joint', snR, 'shinR'), P_('r_joint', faL, 'farmL'), P_('r_joint', faR, 'farmR'), P_('r_torso', torso, 'torso'), P_('r_head', head, 'head'), P_('r_eye', head, 'head'),
    P_('r_pad', shL, 'uarmL'), P_('r_pad', shR, 'uarmR'), P_('r_uarm', shL, 'uarmL'), P_('r_uarm', shR, 'uarmR'), P_('r_farm', faL, 'farmL'), P_('r_farm', faR, 'farmR'),
    P_('r_thigh', thL, 'thighL'), P_('r_thigh', thR, 'thighR'), P_('r_shin', snL, 'shinL'), P_('r_shin', snR, 'shinR'), P_(RGUN[cls], gun, 'gun')];
  let pod = null;
  if (cls === 'rocket' || cls === 'mortar') { pod = J(torso, -0.28, 0.92, 0.1); parts.push(P_('r_pod', pod, 'torso')); }
  const smk = J(torso, 0.26, 0.86, 0.18); parts.push(P_('r_smk', smk, 'torso'));
  return { root, tilt, hips, torso, head, shL, shR, faL, faR, thL, thR, snL, snR, gun, pod, parts };
}
// ===== хват оружия: руки тянутся к рукояти и цевью (IK из двух звеньев) =====
// точки в координатах оружия: b — затыльник (упирается в плечо), r — пистолетная рукоять, l — цевьё, m — магазин
const GRIP = {
  h_ak:  { b: [0, 0.0, 0.2],  r: [0.012, -0.095, -0.07], l: [-0.01, -0.06, -0.36], m: [0, -0.17, -0.27] },
  h_pkm: { b: [0, 0.0, 0.23], r: [0.012, -0.09, -0.02],  l: [-0.01, -0.07, -0.4],  m: [0.03, -0.17, -0.2] },
  h_svd: { b: [0, 0.0, 0.24], r: [0.012, -0.08, -0.04],  l: [-0.01, -0.05, -0.42], m: [0, -0.17, -0.22] },
  h_rpg: { b: [0, 0.0, 0.26], r: [0.01, -0.12, -0.05],   l: [-0.01, -0.08, -0.36], m: [0, -0.12, -0.2] },
  r_rifle: { b: [0, 0.0, 0.07], r: [0.02, -0.22, -0.2], l: [-0.02, -0.1, -0.42], m: [0, -0.2, -0.3] },
  r_mg:    { b: [0, 0.0, 0.1],  r: [0.02, -0.2, -0.15], l: [-0.02, -0.12, -0.45], m: [0.13, -0.2, -0.2] },
  r_long:  { b: [0, 0.0, 0.12], r: [0.02, -0.2, -0.2],  l: [-0.02, -0.08, -0.5], m: [0, -0.18, -0.3] },
};
const IKV = { a: new V3(), b: new V3(), c: new V3(), d: new V3(), e: new V3(), f: new V3(), x: new V3(), y: new V3(), z: new V3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), up: new V3(0, 1, 0) };
// плечо sh (сустав в торсе), предплечье fa; цель — в координатах торса; pole — куда смотрит локоть
function solveArm(sh, fa, target, L1, L2, pole) {
  const t = IKV.a.copy(target).sub(sh.position);
  let d = t.length(); if (d < 1e-4) return;
  const dir = t.multiplyScalar(1 / d); d = clamp(d, Math.abs(L1 - L2) + 0.02, (L1 + L2) * 0.999);
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  const pp = IKV.b.copy(pole).addScaledVector(dir, -pole.dot(dir)); if (pp.lengthSq() < 1e-6) pp.set(0, -1, 0); pp.normalize();
  const up = IKV.c.copy(dir).multiplyScalar(cosA).addScaledVector(pp, sinA).normalize();           // плечевая кость
  const fd = IKV.d.copy(dir).multiplyScalar(d).addScaledVector(up, -L1).normalize();                 // предплечье
  const bend = Math.acos(clamp(up.dot(fd), -1, 1));
  const Y = IKV.y.copy(up).negate();
  const Z = IKV.z.copy(fd).addScaledVector(up, -fd.dot(up)); if (Z.lengthSq() < 1e-6) Z.copy(pp); Z.normalize().negate();
  const X = IKV.x.crossVectors(Y, Z).normalize();
  sh.quaternion.setFromRotationMatrix(IKV.m.makeBasis(X, Y, Z));
  fa.rotation.set(bend, 0, 0);
}
const POLE_R = new V3(0.7, -1, 0.25), POLE_L = new V3(-0.45, -1, 0.1), RPOLE_R = new V3(0.8, -1, 0.3), RPOLE_L = new V3(-0.8, -1, 0.3);
const LOWDIR = new V3(-0.5, -0.33, -0.8).normalize(), RELDIR = new V3(-0.3, -0.4, -0.86).normalize(), _gT = new V3(), _gq = new THREE.Quaternion(), _hR = new V3();
// mode: aim | low | reload; pocket — точка плеча в торсе; aimDir в мире (для aim)
function holdGun(u, bot, mode, dt) {
  const r = u.rig, g = r.gun; if (r.gk === undefined) r.gk = GRIP[(r.parts.find((p) => p.zone === 'gun') || {}).key] || null; const gk = r.gk;
  if (!gk) return;
  r.root.updateMatrixWorld(true);
  // направление ствола в координатах торса
  const yaw = bot ? u.aimYaw : u.yaw;
  if (mode === 'aim') { const p = clamp(u.pitch + (u.kick || 0) * 0.07, -1.2, 1.2), cp = Math.cos(p); _gT.set(-Math.sin(yaw) * cp, Math.sin(p), -Math.cos(yaw) * cp); }
  else _gT.copy(mode === 'low' ? LOWDIR : RELDIR).applyAxisAngle(IKV.up, yaw);   // в осях тела, независимо от наклона корпуса
  r.torso.getWorldQuaternion(IKV.q2); _gT.applyQuaternion(IKV.q2.invert());
  const Zg = IKV.z.copy(_gT).negate().normalize(), Xg = IKV.x.crossVectors(IKV.up, Zg); if (Xg.lengthSq() < 1e-6) Xg.set(1, 0, 0); Xg.normalize();
  const Yg = IKV.y.crossVectors(Zg, Xg);
  _gq.setFromRotationMatrix(IKV.m.makeBasis(Xg, Yg, Zg));
  if (!u.gq) { u.gq = _gq.clone(); u.gp = new V3(); }
  const k = 1 - Math.exp(-dt * (mode === 'aim' ? 16 : 9));
  u.gq.slerp(_gq, u.gq.angleTo(_gq) > 2 ? 1 : k);
  const sc = g.scale.x;
  const pk = bot ? IKV.e.set(0.2, 0.6, -0.36) : mode === 'aim' ? (u.cls === 'rpg' ? IKV.e.set(0.17, 0.62, 0.02) : IKV.e.set(0.14, 0.5, -0.17)) : mode === 'low' ? IKV.e.set(0.16, 0.44, -0.2) : IKV.e.set(0.13, 0.42, -0.22);
  pk.z += (u.kick || 0) * 0.05;
  const bp = IKV.f.fromArray(gk.b).multiplyScalar(sc).applyQuaternion(u.gq);
  const tgt = pk.sub(bp);
  if (u.gp.lengthSq() === 0) u.gp.copy(tgt); else u.gp.lerp(tgt, k);
  g.position.copy(u.gp); g.quaternion.copy(u.gq);
  const L = bot ? 0.44 : 0.3;
  const hR = IKV.f.fromArray(gk.r).multiplyScalar(sc).applyQuaternion(u.gq).add(u.gp);
  solveArm(r.shR, r.faR, _hR.copy(hR), L, L, bot ? RPOLE_R : POLE_R);
  if (u.hp < 45 && !bot && mode !== 'reload' && !u.target && !u.mv) return;   // раненый держится за бок левой рукой
  const hl = mode === 'reload' ? gk.m : gk.l;
  const hL = IKV.f.fromArray(hl).multiplyScalar(sc).applyQuaternion(u.gq).add(u.gp);
  if (mode === 'reload') { const ph = (B.t * 1.6 + u.id) % 1; hL.y -= Math.sin(ph * Math.PI) * 0.18; hL.x -= Math.sin(ph * Math.PI) * 0.06; }
  solveArm(r.shL, r.faL, hL, L, L, bot ? RPOLE_L : POLE_L);
}
const DEP = { head: ['head'], uarmL: ['uarmL', 'farmL'], uarmR: ['uarmR', 'farmR', 'gun'], farmL: ['farmL'], farmR: ['farmR', 'gun'], thighL: ['thighL', 'shinL'], thighR: ['thighR', 'shinR'], shinL: ['shinL'], shinR: ['shinR'], gun: ['gun'] };
const RZ = { head: [2600, 55], torso: [4200, 175], pelvis: [3600, 130], uarmL: [2500, 60], uarmR: [2500, 60], farmL: [2300, 50], farmR: [2300, 50], thighL: [3000, 85], thighR: [3000, 85], shinL: [2800, 70], shinR: [2800, 70] };
const ZNAME = { head: 'голова', torso: 'корпус', pelvis: 'таз', uarmL: 'левое плечо', uarmR: 'правое плечо', farmL: 'левая рука', farmR: 'оружейная рука', thighL: 'левое бедро', thighR: 'правое бедро', shinL: 'левая голень', shinR: 'правая голень' };

/* ================= юниты ================= */
const RW = {
  assault: { id: 'r_assault', mv: 840, bc: 0.21, g: 9.5, sh: 0, sg: 1.5, rpm: 650, burst: [3, 6], pause: [0.35, 0.8], spread: 1.25, mag: 40 },
  heavy:   { id: 'r_heavy',   mv: 860, bc: 0.25, g: 12, sh: 0, sg: 1.5, rpm: 780, burst: [10, 18], pause: [0.55, 1.1], spread: 2.5, mag: 150 },
  scout:   { id: 'r_scout',   mv: 950, bc: 0.32, g: 13, sh: 0, sg: 1.8, rpm: 60, burst: [1, 1], pause: [2.0, 3.5], spread: 0.35, mag: 8 },
};
RW.rocket = RW.assault; RW.mortar = RW.assault;
const units = [];
const isBot = (u) => u.team === 'r' && !u.man;
const OPFOR = new THREE.Color(0.5, 0.56, 0.7);
let uid = 0;
const PL = { isPlayer: true, team: 'h', robot: false, alive: true, hp: 100, pos: new V3(), vel: new V3(), right: new V3(1, 0, 0), lastHit: -99, Z: null, crouch: 0, kit: 1, firedT: -99, squad: null, id: -1, cls: 'player' };
const B = { pvp: false, active: false, over: false, N: 6, t: 0, rumbleT: 8, artLeft: 3, kills: 0, lost: 0, robotsKilled: 0, humansDown: 0, hitsE: 0,
  loadout: [], deadT: 0, dmgA: 0, dirs: [], hudT: 0, shells: [], startShots: 0, brainT: 0, phaseD: 'hold', side: 'h', scen: 'def', wave: 1, contactT: -99, lullSaid: false, flareT: 20, spect: false, kc: {}, kw: {}, healed: 0, trioKills: 0, announced: new Set(), sitT: 60, horizT: 5, cricketT: 1, fireT: 0, smokeSaid: 0 };
const squads = [];
const TK = { h: new Map(), r: new Map() };   // знание стороны: враг → {pos, t}
const HCLS = { crew: 'экипаж', lead: 'командир', rifle: 'стрелок', mg: 'пулемётчик', sniper: 'снайпер', rpg: 'гранатомётчик', medic: 'санитар', hmg: 'расчёт «Корда»', mortar: 'миномётчик' };
const RCLS = { assault: 'штурмовик', heavy: 'тяжёлый', rocket: 'ракетный', scout: 'разведчик', mortar: 'миномётный' };
const clsName = (c) => HCLS[c] || RCLS[c] || c;

function makeUnit(team, cls, pos, yaw) {
  const man = team === 'h' || !!B.pvp;
  const rig = man ? rigHuman(cls) : rigRobot(cls);
  const u = {
    id: uid++, team, cls, rig, pos: pos.clone(), yaw, aimYaw: yaw, pitch: 0, alive: true, down: false, vel: new V3(), right: new V3(1, 0, 0),
    hp: 100, gone: new Set(), state: 'pos', dest: null, spot: null, slot: null, target: null, aimZone: 'torso', aimT: 0, cool: rnd(0.5, 2), burst: 0, st: rnd(0, 2), mag: 30, reloadT: 0,
    supp: 0, rangeErr: gauss() * 0.04, mv: 0, ph: Math.random() * TAU, kick: 0, crouch: man ? 1 : 0, crouchT: man ? 1 : 0, pv: null, T: {}, man,
    fall: null, slide: new V3(), buckle: 0, crawl: false, pose: null, writhe: false, rocketCool: rnd(6, 12), moveDelay: 0, squad: null, expT: 0, bc: new V3(), stagger: 0, staggerPh: 0,
    aw: new Map(), pt: Math.random() * 0.5, head: 0, scan: Math.random() * TAU, firedT: -99, kits: man ? (cls === 'medic' ? 4 : 1) : 0, healT: 0, patient: null, run: false, jumpT: 0, smokes: team === 'r' && !man ? 2 : 0, nvg: cls === 'lead' || cls === 'sniper' || cls === 'hmg',
  };
  if (!man) {
    const k = cls === 'heavy' ? 1.3 : cls === 'scout' ? 0.85 : 1;
    u.Z = {};
    for (const z in RZ) u.Z[z] = { armor: RZ[z][0] * k, hp: RZ[z][1] * k, max: RZ[z][1] * k, int: 1 };
    u.wp = RW[cls]; u.mag = u.wp.mag;
    u.speed = cls === 'heavy' ? 4.6 : cls === 'scout' ? 6.4 : 6.0;
    u.gren = cls === 'assault' ? 2 : 0;
  } else {
    u.wp = W_(cls === 'mg' ? 'pkm' : cls === 'sniper' ? 'svd' : cls === 'rpg' ? 'rpg' : 'ak');
    u.mag = cls === 'mg' ? 100 : cls === 'sniper' ? 10 : cls === 'rpg' ? 1 : 30;
    u.speed = 4.8;
    u.gren = cls === 'rifle' || cls === 'lead' ? 2 : 1;
    if (cls === 'lead') u.smokes = 2; else if (cls === 'rifle' || cls === 'medic') u.smokes = 1;
  }
  u.smokeRk = cls === 'rpg' || cls === 'rocket' ? 1 : 0;
  u.vog = cls === 'lead' ? 4 : cls === 'rifle' && Math.random() < 0.5 ? 3 : 0;   // ГП-25 у командира и половины стрелков
  units.push(u);
  return u;
}
const faceYaw = (dx, dz) => Math.atan2(-dx, -dz);
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }
const canShoot = (u) => !u.gone.has('farmR') && !u.gone.has('uarmR') && !u.gone.has('gun');
function zonePoint(u, zone, out) {
  out = out || new V3();
  const p = u.rig.parts.find((q) => q.zone === zone && q.hb && !u.gone.has(zone)) || u.rig.parts.find((q) => q.hb && q.zone === 'torso') || u.rig.parts.find((q) => q.hb);
  const hb = p.hb;
  return out.set(hb[0], hb[1], hb[2]).applyMatrix4(p.o.matrixWorld);
}
function aimPointOf(t, zone, out) {
  if (t.veh && vHid(t)) { const v = t.veh; return out.set(v.pos.x, v.pos.y + (t.seat === 'gun' ? v.K.turY : 1.3), v.pos.z); }   // внутри машины — целятся в корпус
  if (t.isPlayer) { const e = plEye(); return out.set(e.x, e.y - (t.robot ? 0.45 : 0.12), e.z); }
  return zonePoint(t, zone || 'torso', out);
}
const _ple = new V3();
function plEye() { if (B.veh && B.active) { seatPos(B.veh.v, B.veh.seat, _ple); _ple.y += B.veh.seat === 'gun' && B.veh.v.K.open ? 1.55 : 1.05; return _ple; } return camera.position; }
function eyeOf(u, out) {
  if (u.isPlayer) return out.copy(plEye());
  return out.set(u.pos.x, u.pos.y + (isBot(u) ? (u.crawl ? 0.6 : 2.1 - u.crouch * 0.6) : lerp(1.6 - u.crouch * 0.55, 0.38, u.proneK || 0)), u.pos.z);
}
const enemyTeam = (t) => (t === 'h' ? 'r' : 'h');
const isFriend = (team) => team === B.side;

/* ================= эффекты ================= */
function flashFX(p, big) { SS.fxGlow(p, 0xffc46a, big ? 0.6 : 0.4, big ? 0.9 : 0.6, 0.07, null, 1, 0, 0, big ? 9 : 6); }
function sparks(p, n, size) {
  SS.spawnSpark(p, size || 0.35);
  const fl = terrainH(p.x, p.z);
  for (let i = 0; i < n; i++) SS.fxGlow(p, 0xffd27a, 0.12, 0.04, rnd(0.25, 0.6), _v.set(gauss() * 4, rnd(1, 5), gauss() * 4), 1, 1, fl, 1.5);
}
const smokers = [];
const craterTex = (function () { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(25,20,15,.95)'); g.addColorStop(0.55, 'rgba(55,45,32,.8)'); g.addColorStop(0.8, 'rgba(90,75,52,.45)'); g.addColorStop(1, 'rgba(90,75,52,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const craterMat = new THREE.MeshLambertMaterial({ map: craterTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const craterGeo = new THREE.PlaneGeometry(1, 1); craterGeo.rotateX(-Math.PI / 2);
const craters = [];
const debris = [];
const debrisMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x8c8580 });
function spawnDebris(u, zones, imp) {
  const rootPart = u.rig.parts.find((p) => p.zone === zones[0]);
  if (!rootPart) return;
  const base = rootPart.o.matrixWorld, inv = _m.copy(base).invert();
  const grp = new THREE.Group();
  for (const p of u.rig.parts) {
    if (zones.indexOf(p.zone) < 0 || u.gone.has(p.zone)) continue;
    const mesh = new THREE.Mesh(PT[p.key].geo, p.key === 'r_eye' ? glowMat : debrisMat);
    mesh.matrixAutoUpdate = false; mesh.matrix.multiplyMatrices(inv, p.o.matrixWorld); mesh.castShadow = SHD;
    grp.add(mesh);
  }
  base.decompose(grp.position, grp.quaternion, grp.scale);
  scene.add(grp);
  const v = imp ? imp.clone().setY(0).normalize().multiplyScalar(rnd(2.5, 6)) : new V3(gauss() * 2, 0, gauss() * 2); v.y = rnd(2.5, 5.5);
  debris.push({ g: grp, v, w: new V3(gauss() * 8, gauss() * 8, gauss() * 8), t: 0, rest: false });
  while (debris.length > 45) { const d = debris.shift(); scene.remove(d.g); }
}
function updateDebris(dt) {
  for (const d of debris) {
    d.t += dt;
    if (d.rest) continue;
    d.v.y -= 9.8 * dt;
    d.g.position.addScaledVector(d.v, dt);
    const wl = d.w.length();
    if (wl > 0.01) { _q.setFromAxisAngle(_v.copy(d.w).divideScalar(wl), wl * dt); d.g.quaternion.premultiply(_q); }
    const gy = terrainH(d.g.position.x, d.g.position.z) + 0.1;
    if (d.g.position.y < gy) {
      d.g.position.y = gy;
      if (Math.abs(d.v.y) > 1.2) SS.spawnPuff(d.g.position, 0x8a7a5c, 0.6, 1.2, 1, 0.3, 0.1);
      d.v.y = -d.v.y * 0.3; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.5);
      if (d.v.length() < 0.6) d.rest = true;
    }
  }
}

/* ================= дымовые завесы ================= */
function makeSmoke(pos, r, life, np, fixed) {
  const s = { pos: pos.clone(), r, t: 0, life, dens: 0, fixed };
  const w = fixed ? [0, 0] : SS.windAt(pos.z, SS.getSimT());
  for (let i = 0; i < (np == null ? 12 : np); i++) {
    const p = _v.set(pos.x + gauss() * r * 0.4, pos.y + Math.abs(gauss()) * r * (fixed ? 0.35 : 0.2) + (fixed ? 0.8 : 2), pos.z + gauss() * r * 0.4);
    SS.fxSmoke(p, 0xbdbcb4, r * (fixed ? 1.05 : 1.2), r * (fixed ? rnd(1.4, 1.6) : rnd(2, 2.5)), life * rnd(0.85, 1.1), _v2.set(w[0] * 0.35 + gauss() * 0.2, 0.15, w[1] * 0.35 + gauss() * 0.2), 0.9, 0, 0, 0);
  }
  smokes.push(s);
  const d = pos.distanceTo(camera.position); const AC = SS.getAC(); if (AC && d < 600) SS.noiseHit(AC.currentTime + d / 343, 1.2, 'lowpass', 600, clamp(20 / (d + 20), 0.03, 0.4));
}
function updateSmokes(dt) {
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i]; s.t += dt;
    const w = SS.windAt(s.pos.z, SS.getSimT());
    if (!s.fixed) { s.pos.x += w[0] * dt * 0.35; s.pos.z += w[1] * dt * 0.35; }
    s.dens = Math.min(1, s.t / 3) * (1 - smoothS(s.life * 0.6, s.life, s.t));
    // шашка дымит ещё долго: плотные клубы у земли
    if (!s.fixed && s.t < s.life * 0.55 && (s.acc = (s.acc || 0) + dt) > 1.6 && Math.abs(s.pos.x - camera.position.x) + Math.abs(s.pos.z - camera.position.z) < 1400) {
      s.acc = 0; const k = 1 - s.t / (s.life * 0.55);
      for (let j = 0; j < 1; j++) SS.fxSmoke(_v.set(s.pos.x + gauss() * s.r * 0.3, s.pos.y + 1.5 + Math.random() * 2, s.pos.z + gauss() * s.r * 0.3), 0xc4c3bb, s.r * 1.1, s.r * rnd(2.1, 2.6), rnd(18, 24), _v2.set(w[0] * 0.3 + gauss() * 0.3, 0.25, w[1] * 0.3 + gauss() * 0.3), 0.75 + 0.2 * k, 0, 0, 0);
    }
    if (s.t > s.life) smokes.splice(i, 1);
  }
}
// дымовая завеса стеной: несколько облаков поперёк направления
function smokeWall(pt, dirV, n) {
  const d = _v3.set(dirV.x, 0, dirV.z); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize();
  const px = -d.z, pz = d.x;
  for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2) * 11 + gauss() * 1.5; const x = pt.x + px * o + d.x * gauss() * 2, z = pt.z + pz * o + d.z * gauss() * 2; makeSmoke(new V3(x, terrainH(x, z), z), rnd(12, 15), rnd(75, 95), 10, false); }
}
function throwSmoke(u, at) {
  if (u.smokes <= 0) return;
  u.smokes--;
  const from = u.pos.clone().add(_v.set(0, 2.2, 0));
  sparks(from, 0, 0.2);
  const p = at.clone(); p.y = terrainH(p.x, p.z);
  setTimeout(() => { if (B.active) makeSmoke(p, rnd(11, 15), rnd(55, 75)); }, 1200);
}

/* ================= звуки ================= */
function boom(dist, power) {
  const AC = SS.getAC(); if (!AC) return;
  const t = AC.currentTime + dist / 343, v = clamp(60 * power / (dist + 40), 0.05, 1.2);
  { const R = SS.SND.pick('bigf'); if (R) SS.playBuf(R.b, t, 2.2 * v, 0.4 + Math.random() * 0.12, clamp(9000 / (1 + dist / 90), 500, 9000), 0.5, { off: R.off, bus: SS.getGun(), gun: dist < 200 }); }   // раскат взрыва — запись, замедленная вдвое
  SS.noiseHit(t, 1.6 + power * 0.4, 'lowpass', 180 + 200 / (1 + dist / 100), v, 0, 0.9);
  SS.tone(t, 52, 1.1, v * 0.95, 'sine', 24);
  if (dist < 180) { SS.noiseHit(t, 0.12, 'highpass', 1200, v * 0.75); SS.noiseHit(t + 0.02, 0.5, 'bandpass', 2400, v * 0.25, 1.5); }
  if (dist < 120) for (let i = 0; i < 5; i++) SS.noiseHit(t + 0.35 + Math.random() * 0.9, 0.06, 'bandpass', 700 + Math.random() * 900, v * 0.18, 2);
  SS.noiseHit(t + 0.4, 2.6, 'lowpass', 120, v * 0.32, 0, 0.7);
}
function thud(dist, heavy) { const AC = SS.getAC(); if (!AC || dist > 250) return; const v = clamp(25 / (dist + 20), 0.03, 0.6) * (heavy ? 1 : 0.5); const t = AC.currentTime + dist / 343; SS.noiseHit(t, 0.35, 'lowpass', 220, v); if (heavy) SS.tone(t, 70, 0.3, v * 0.7, 'triangle', 40); }
function whistle(dist) { const AC = SS.getAC(); if (!AC) return; SS.tone(AC.currentTime, 1700, 1.5, clamp(25 / (dist + 25), 0.02, 0.25), 'sine', 450); }
function ring(v) { const AC = SS.getAC(); if (!AC) return; SS.tone(AC.currentTime, 3600, 2.5, 0.05 * v, 'sine'); }
function clank(pt) { const AC = SS.getAC(); const dist = pt.distanceTo(camera.position); if (AC && dist < 300) SS.tone(AC.currentTime + dist / 343, rnd(1800, 3200), 0.12, clamp(8 / (dist + 8), 0.02, 0.3), 'triangle', rnd(900, 1500)); }
function mortarThump(dist) { const AC = SS.getAC(); if (!AC) return; const t = AC.currentTime + dist / 343, v = clamp(30 / (dist + 30), 0.05, 0.8); SS.noiseHit(t, 0.5, 'lowpass', 300, v); SS.tone(t, 90, 0.25, v * 0.6, 'sine', 45); }

/* ================= сообщения ================= */
let lastFeed = '';
function feed(text, cls) {
  if (text === lastFeed) return; lastFeed = text; if (window.__fl) window.__fl.push(text); if (SS.VOICE) SS.VOICE.onFeed(text);
  const f = $('feed'); const d = document.createElement('div'); d.textContent = text; if (cls) d.className = cls;
  f.insertBefore(d, f.firstChild);
  while (f.children.length > 2) f.removeChild(f.lastChild);
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 4500);
}
function dirWord(p) {
  const a = Math.atan2(p.x - PL.pos.x, -(p.z - PL.pos.z)) * 180 / Math.PI;
  const w = ['север', 'северо-восток', 'восток', 'юго-восток', 'юг', 'юго-запад', 'запад', 'северо-запад'];
  return w[((Math.round(a / 45) % 8) + 8) % 8];
}

/* ================= падение и позы ================= */
function startFall(u, dirWorld, w0, max, L) {
  const dx = dirWorld.x, dz = dirWorld.z, l = Math.hypot(dx, dz) || 1;
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  const lx = (dx * c - dz * s) / l, lz = (dx * s + dz * c) / l;
  u.fall = { th: 0.02, w: w0, max, L, ax: new V3(lz, 0, -lx), done: false, bounced: 0 };
}
function updateFall(u, dt) {
  const f = u.fall; if (!f || f.done) return;
  f.w += (9.8 / f.L) * Math.sin(f.th + 0.06) * dt;
  f.th += f.w * dt;
  if (f.th >= f.max) {
    f.th = f.max;
    if (Math.abs(f.w) < 0.5 || f.bounced > 2) { f.w = 0; f.done = true; }
    else {
      if (!f.bounced) { const d = u.pos.distanceTo(camera.position); thud(d, isBot(u)); SS.spawnPuff(_v.set(u.pos.x, u.pos.y + 0.2, u.pos.z), 0x8a7a5c, isBot(u) ? 1.6 : 0.8, 1.6, isBot(u) ? 3 : 2, 0.4, 0.6); if (isBot(u) && d < 60) SHAKE.a += 0.008; }
      f.w = -f.w * 0.22; f.bounced++;
    }
  }
  if (f.th < 0) { f.th = 0; f.w = Math.abs(f.w) * 0.5; }
  u.pos.addScaledVector(u.slide, dt); u.slide.multiplyScalar(Math.exp(-dt * 2.5));
  u.pos.y = terrainH(u.pos.x, u.pos.z);
}
const PV_H = ['hipsY', 'thL', 'thR', 'snL', 'snR', 'torX', 'torY', 'headX', 'headY', 'shLx', 'shLz', 'shRx', 'shRz', 'faL', 'faR', 'gunX'];
const DOWN_H = {
  back:  { hipsY: 0.95, thL: 0.25, thR: 0.6, snL: -0.3, snR: -1.0, torX: 0.15, torY: 0, headX: -0.35, headY: 0.4, shLx: 2.7, shLz: -0.7, shRx: 1.0, shRz: 0.9, faL: 0.3, faR: 1.1, gunX: 0, fall: 'back', max: 1.52 },
  front: { hipsY: 0.95, thL: -0.1, thR: 0.25, snL: -0.25, snR: -0.7, torX: 0.05, torY: 0.2, headX: 0.5, headY: -0.6, shLx: 3.0, shLz: -0.3, shRx: 2.4, shRz: 0.4, faL: 0.4, faR: 0.9, gunX: 0, fall: 'front', max: 1.5 },
  side:  { hipsY: 0.95, thL: 1.2, thR: 0.9, snL: -1.7, snR: -1.3, torX: -0.55, torY: 0, headX: 0.3, headY: 0.2, shLx: 1.5, shLz: 0, shRx: 1.0, shRz: 0.2, faL: 1.4, faR: 1.0, gunX: 0, fall: 'side', max: 1.5 },
  sit:   { hipsY: 0.24, thL: 1.35, thR: 1.2, snL: -0.35, snR: -0.75, torX: -0.3, torY: 0.25, headX: 0.75, headY: 0.3, shLx: 0.35, shLz: -0.25, shRx: 0.7, shRz: 0.25, faL: 0.6, faR: 1.0, gunX: 0, fall: 'back', max: 0.42 },
  knees: { hipsY: 0.52, thL: 0.0, thR: 0.15, snL: -1.6, snR: -1.5, torX: -1.0, torY: 0, headX: 0.6, headY: 0, shLx: 0.5, shLz: -0.2, shRx: 0.9, shRz: 0.25, faL: 1.4, faR: 1.2, gunX: 0, fall: 'front', max: 0.3 },
};
function initPV(keys, src) { const o = {}; keys.forEach((k) => { o[k] = src[k] || 0; }); return o; }
function blendPV(u, keys, rate) { const k = Math.min(1, rate); for (const key of keys) u.pv[key] += ((u.T[key] || 0) - u.pv[key]) * k; }

function downHuman(u, by, dir, blast) {
  if (!u.alive) return;
  u.alive = false; u.down = true; u.state = 'down'; u.downT = B.t; u.tqT = Math.random() < 0.45 ? B.t + rnd(6, 13) : 0; B.humansDown++; u.prone = false; u.proneK = 0;
  if (u.spot) { u.spot.used = null; u.spot = null; }
  if (u.nest) { u.nest.crew = u.nest.crew.filter((c) => c !== u); u.nest = null; }
  if (u.mortar) { u.mortar.crew = u.mortar.crew.filter((c) => c !== u); u.mortar = null; }
  const fwd = new V3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw));
  const fromFront = dir ? fwd.dot(dir) < 0 : true;
  const inT = inTrench(u.pos);
  const opts = PITS.length && SS.pitAt(u.pos.x, u.pos.z) ? ['sit', 'knees'] : blast ? ['back', 'side', 'front'] : fromFront ? (inT ? ['sit', 'knees', 'back', 'side'] : ['back', 'knees', 'side', 'back']) : ['front', 'side', 'front'];
  u.pose = pickR(opts);
  const D = DOWN_H[u.pose];
  if (u.pose === 'sit' && inT) u.yaw += Math.PI;
  const f2 = new V3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw));
  const fd = D.fall === 'back' ? f2.clone().negate() : D.fall === 'front' ? f2.clone() : new V3(Math.cos(u.yaw), 0, -Math.sin(u.yaw)).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
  startFall(u, fd, blast ? rnd(2, 3.5) : rnd(0.3, 0.9), D.max, 0.9);
  if (blast && dir && !(PITS.length && SS.pitAt(u.pos.x, u.pos.z))) u.slide.copy(dir).setY(0).normalize().multiplyScalar(rnd(2, 4));
  u.writhe = Math.random() < 0.55;
  if (!u.gone.has('gun')) { u.gone.add('gun'); addDrop(u); }
  SS.spawnPuff(_v2.set(u.pos.x, u.pos.y + 1.1, u.pos.z), 0x6b0d0d, 0.45, 0.9, 2, 0.1, 0.05);
  if (B.match) { if (ADVM()) { advIncap(u); return; } u.dead = true; u.writhe = false; matchKill(u); return; }
  if (isFriend(u.team)) {
    vSay(pickR(['Санитара сюда!', 'Брат, держись!', 'Человек упал!']), u, { force: true });
    B.lost++;
    const mine = u.squad && PL.squad === u.squad;
    const lines = ['Санитара! Ранен ' + clsName(u.cls), clsName(u.cls) + ' выбыл', 'Ранен ' + clsName(u.cls) + '! Прикрыть!'];
    if (by === 'player') feed('Вы попали по своему!', 'bad'); else if (mine || Math.random() < 0.35) feed((mine ? 'Тройка: ' : '') + pickR(lines), 'bad');
  } else if (by === 'player') { if (Math.random() < 0.5) vSay(pickR(['Готов!', 'Есть один!', 'Минус один!']), null, { pitch: 1.05 }); B.kills++; B.kc[u.cls] = (B.kc[u.cls] || 0) + 1; if (B.curWeap) B.kw[B.curWeap] = (B.kw[B.curWeap] || 0) + 1; HM.t = 0.45; HM.kind = 'kill'; feed('' + (B.pvp ? 'Противник' : 'Человек') + ' выведен из строя (' + clsName(u.cls) + ')', 'me'); }
}
function killRobot(u, by, dir, blast) {
  if (!u.alive) return;
  u.alive = false; u.state = 'dead'; B.robotsKilled++;
  if (u.spot) { u.spot.used = null; u.spot = null; }
  if (!u.gone.has('gun') && !u.gone.has('farmR')) { u.gone.add('gun'); addDrop(u); }
  const mv = u.vel.length();
  const fd = mv > 0.3 ? u.vel.clone().setY(0).normalize() : (dir ? dir.clone().setY(0).normalize() : new V3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw)));
  if (dir && mv > 0.3) fd.addScaledVector(dir.clone().setY(0).normalize(), 0.5).normalize();
  if (!u.crawl) { startFall(u, fd, (blast ? 1.6 : 0.25) + mv * 0.3, 1.42, 1.3); u.slide.copy(u.vel).multiplyScalar(0.8); }
  u.buckle = 0.001;
  const p = zonePoint(u, 'torso', new V3());
  explode(p.clone(), 0.45, { noDamage: true, ground: false });
  sparks(p, 12, 0.9);
  smokers.push({ u, zone: 'torso', t: 40, acc: 0, big: true });
  if (by === 'player') { B.kills++; B.kc[u.cls] = (B.kc[u.cls] || 0) + 1; if (B.curWeap) B.kw[B.curWeap] = (B.kw[B.curWeap] || 0) + 1; HM.t = 0.45; HM.kind = 'kill'; feed('Робот уничтожен (' + (B.curWeap === 'mortar' ? 'миномёт' : B.curWeap === 'grenade' ? 'граната' : SS.curRifle().name) + ', ' + Math.round(u.pos.distanceTo(PL.pos)) + ' м)', 'me'); }
  else feed((isFriend('r') ? 'Потерян ' : 'Уничтожен ') + clsName(u.cls) + (isFriend('r') ? '' : ' робот'), isFriend('r') ? 'bad' : '');
  if (isFriend('r')) B.lost++;
}
const dmgK = (team) => clamp(+(team === B.side ? S.dmgF : S.dmgE) || 5, 1, 10) / 5;
function partDamage(u, zone, dmg, wear, by, dir) {
  if (!u.alive) return;
  B.dmgT = B.dmgT || {}; B.dmgT[u.team] = B.t;
  { const k = dmgK(u.team); dmg *= k; wear *= k; }
  const Z = u.Z[zone]; if (!Z || u.gone.has(zone)) return;
  Z.hp -= dmg; Z.int = Math.max(0, Z.int - wear);
  if (Z.hp > 0) return;
  if (zone === 'torso' || zone === 'pelvis') { killRobot(u, by, dir); return; }
  const dep = DEP[zone].filter((z) => !u.gone.has(z));
  const pt = zonePoint(u, zone, new V3());
  spawnDebris(u, dep, dir || new V3(gauss(), 0, gauss()));
  dep.forEach((z) => u.gone.add(z));
  sparks(pt, 10, 0.7); SS.spawnPuff(pt, 0x2e2c2a, 1.0, 2.5, 2, 0.6, 0.15);
  smokers.push({ u, zone: zone.startsWith('farm') || zone.startsWith('uarm') || zone === 'head' ? 'torso' : 'pelvis', t: 20, acc: 0 });
  if (by === 'player') feed('Робот: ' + (zone === 'head' ? 'голова сбита' : VZN[zone] + ' оторвана'), 'me');
  if ((zone.startsWith('thigh') || zone.startsWith('shin')) && !u.crawl) {
    u.crawl = true; u.state = 'pos'; u.vel.set(0, 0, 0);
    if (u.spot) { u.spot.used = null; u.spot = null; }
    const side = zone.endsWith('L') ? -1 : 1;
    const fd = new V3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw)).addScaledVector(new V3(Math.cos(u.yaw), 0, -Math.sin(u.yaw)), side * 0.6).normalize();
    startFall(u, fd, 0.4, 1.38, 1.3);
  }
}
function robotBullet(u, zone, E, b, pt) {
  const Z = u.Z[zone]; if (!Z) return;
  const thr = Z.armor * Z.int;
  const by = b.player ? 'player' : '';
  const dir = b.v.clone().normalize();
  if (E > thr) {
    sparks(pt, 2, 0.3); SS.spawnPuff(pt, 0x2a2826, 0.4, 1.2, 1, 0.5, 0.05);
    if (b.player) { HM.t = 0.25; HM.kind = 'pen'; }
    partDamage(u, zone, (E - thr * 0.5) / 28, 0.12, by, dir);
  } else {
    sparks(pt, 3, 0.3);
    if (b.player) { HM.t = 0.2; HM.kind = 'ric'; }
    clank(pt);
    if (!b.rico && Math.random() < 0.6) {
      const n = _v.set(gauss(), Math.abs(gauss()) * 0.6, gauss()).normalize();
      const d = dir.clone().sub(n.multiplyScalar(2 * dir.dot(n))).normalize();
      SS.spawnBullet({ team: b.team, rf: b.rf, origin: pt.clone().addScaledVector(d, 0.6), dir: d, mv: b.v.length() * rnd(0.3, 0.5), tracer: Math.random() < 0.5 ? 0xffc870 : 0, rico: true, dt: 0.003, owner: u });
    }
    partDamage(u, zone, E / 600, 0.045 * E / 1000 * (zone === 'torso' ? 1 : 1.2), by, dir);
  }
  // по роботу стреляют — он знает откуда
  if (b.owner && b.owner.alive) know(u, b.owner, 0.8); else if (b.player) know(u, PL, 0.8);
}
function humanDamage(zone, E) {
  if (zone === 'head') return E < 1900 && Math.random() < 0.45 ? 25 : 100;
  if (zone === 'torso') { const plate = Math.random() < 0.65; return plate && E < 3200 ? 15 + E / 300 : 45 + E / 40; }
  if (zone === 'pelvis') return 30 + E / 60;
  if (zone.startsWith('thigh')) return 25 + E / 90;
  return 16 + E / 130;
}
function hurtHuman(u, dmg, by, dir, blast) {
  dmg *= dmgK(u.team);
  if (!u.alive || (B.match && ((u.protT && u.protT > B.t) || B.match.phase !== 'live'))) return;
  u.flinch = 1; u.flinchS = Math.random() < 0.5 ? -1 : 1;
  u.hp -= dmg; u.supp += 2.5; u.hitT = B.t; if (dir && !blast) { if (!u.fear) u.fear = new V3(); u.fear.copy(u.pos).addScaledVector(dir, -120); u.fearT = B.t; } u.st = Math.max(u.st || 0, rnd(1, 2.2)); B.dmgT = B.dmgT || {}; B.dmgT[u.team] = B.t; u.cause = blast ? "blast" : "bullet";
  if (u.hp <= 0) downHuman(u, by, dir, blast);
  else if (isFriend(u.team) && Math.random() < 0.5) vSay(pickR(['Санитар!', 'Меня зацепило!', 'Ранен!', 'А-а, чёрт!']), u);
  if (u.alive && u.hp < 70 && isFriend(u.team) && u.squad === PL.squad && Math.random() < 0.4) feed('Тройка: ' + clsName(u.cls) + ' ранен!', 'bad');
}

/* ================= игрок как цель ================= */
const PZ_DEF = { head: [2600, 70], torso: [4300, 240], armL: [2500, 80], armR: [2500, 80], legs: [3000, 140] };
// кто и откуда достал: «пулемётчик, ПКМ · 312 м · с северо-востока · в грудь»
const D8F = ['севера', 'северо-востока', 'востока', 'юго-востока', 'юга', 'юго-запада', 'запада', 'северо-запада'];
function whoHit() {
  if (!(B.t - (PL.atkT || -99) < 8)) return PL.robot ? '' : 'потеря крови';
  const a = PL.lastAtk; if (a === PL) return 'свой же ' + (PL.lastWeap || 'взрыв');
  const w = PL.lastWeap || '', z = PL.lastZone && PL.lastZone !== 'blast' ? ZP[PL.lastZone] || (WN[PL.lastZone] ? PL.lastZone : 'chest') : null;
  if (!a || !a.pos) return w || 'взрыв';
  const dx = a.pos.x - P.x, dz = a.pos.z - P.z, d = Math.hypot(dx, dz), dir = D8F[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];
  return (isFriend(a.team) ? 'свой ' : '') + (a.veh ? a.veh.K.name : clsName(a.cls)) + (w ? ', ' + w : '') + ' · ' + Math.round(d) + ' м · с ' + dir + (z ? ' · ' + WN[z].toLowerCase() : '');
}
function playerDown() {
  if (PL.W) for (const k of WP) PL.W[k].b = 0; PL.bleed = 0; bleedUI();
  if (B.match && !ADVM()) { playerDie(); return; }
  if ((PL.revives || 0) >= 2) { feed('Третье тяжёлое ранение — вас уносят с поля. Вы выбыли', 'bad'); playerDie(); return; }
  if (ADVM()) advIncap(PL);
  PL.downed = true; PL.downT = B.t; PL.hp = 1; P.stance = 2; HOOK.speedMul = 0.2; B.dmgA = 1;
  if (B.mounted) dismount();
  { const w = whoHit(); if (w) feed('Вас достал: ' + w, 'bad'); }
  feed(ADVM() ? 'ТЯЖЁЛОЕ РАНЕНИЕ! Минута на санитара: отстреливайтесь лёжа. Или «Не ждать санитара» — к высадке' : 'ТЯЖЁЛОЕ РАНЕНИЕ! 25 секунд: отстреливайтесь лёжа и ждите санитара', 'bad');
}
function revivePlayer(hp, by) {
  PL.revives = (PL.revives || 0) + 1;
  PL.downed = false; PL.hp = hp; HOOK.speedMul = 1; PL.healer = null; PL.calledMedic = false;
  feed((by ? clsName(by.cls) : 'Вы') + ' вытащил вас: +' + hp + '. В строй!', 'me');
}
function reviveUnit(u, hp, by) {
  u.revives = (u.revives || 0) + 1; u.stab = false; u.sheltered = false; u.smoked = 0; u.carryTo = null; u.rescueT = 0;
  u.alive = true; u.down = false; u.state = 'pos'; u.hp = hp; u.fall = null; u.pose = null; u.writhe = false; u.slide.set(0, 0, 0); u.pv = null; u.crouchT = 1;
  u.gone.delete('gun'); u.healer = null; B.humansDown = Math.max(0, B.humansDown - 1); if (isFriend(u.team)) B.lost = Math.max(0, B.lost - 1);
  if (isFriend(u.team) && (u.squad === PL.squad || (by && by.isPlayer) || Math.random() < 0.4)) feed((by && !by.isPlayer ? clsName(by.cls) : 'Вы') + ' спас бойца (' + clsName(u.cls) + '): +' + hp, 'me');
}
/* ---------- ранения игрока по частям тела: тяжесть (зелёный/жёлтый/красный), кровотечение, перевязка ---------- */
const WP = ['head', 'chest', 'belly', 'armL', 'armR', 'legL', 'legR'];
const WN = { head: 'голова', chest: 'грудь', belly: 'живот', armL: 'левая рука', armR: 'правая рука', legL: 'левая нога', legR: 'правая нога' };
const ZP = { head: 'head', torso: 'chest', pelvis: 'belly', farmL: 'armL', farmR: 'armR', thighL: 'legL', thighR: 'legR', shinL: 'legL', shinR: 'legR' };
function woundsReset() { PL.W = {}; for (const k of WP) PL.W[k] = { s: 0, b: 0, band: false }; PL.band = 4; PL.bleed = 0; woundFx(); bleedUI(); }
const wLvl = (w) => (!w || w.s < 4 ? 0 : w.s < 22 ? 1 : w.s < 45 ? 2 : 3);   // 0 цел, 1 лёгкое, 2 среднее, 3 тяжёлое
function woundAdd(part, d) {
  if (!PL.W) woundsReset();
  const w = PL.W[part]; if (!w) return;
  w.s += d;
  if (d >= 8) { w.b = Math.min(1.5, w.b + d / 30 * (part === 'head' ? 0.6 : part === 'belly' || part === 'chest' ? 1.15 : 1)); w.band = false; }
}
function woundSum() { let b = 0; if (PL.W) for (const k of WP) b += PL.W[k].b; PL.bleed = Math.min(3, b); return PL.bleed; }
function woundFx() {   // последствия: хромота, дрожь рук
  const W = PL.W; if (!W) { HOOK.limp = 0; HOOK.armW = 0; return; }
  const lg = Math.max(wLvl(W.legL), wLvl(W.legR)), ar = Math.max(wLvl(W.armL), wLvl(W.armR));
  HOOK.limp = lg >= 3 ? 2 : lg >= 2 ? 1 : lg >= 1 ? 0.4 : 0;
  HOOK.armW = ar >= 3 ? 2 : ar >= 2 ? 1 : ar >= 1 ? 0.35 : 0;
}
function worstBleed() { if (!PL.W) return null; let k = null; for (const p of WP) if (PL.W[p].b > 0.02 && (!k || PL.W[p].b > PL.W[k].b)) k = p; return k; }
const BLV = (b) => (b > 0.9 ? 'сильное кровотечение' : b > 0.4 ? 'кровотечение' : 'сочится кровь');
function bleedUI() {
  let el = $('bleedTag'); if (!el) { el = document.createElement('div'); el.id = 'bleedTag'; document.getElementById('hud').appendChild(el); }
  let dl = $('wDoll');
  if (!dl) {
    dl = document.createElement('div'); dl.id = 'wDoll';
    dl.innerHTML = '<svg viewBox="0 0 40 80"><circle data-p="head" cx="20" cy="8" r="6.5"/><rect data-p="chest" x="12" y="16" width="16" height="15" rx="3"/><rect data-p="belly" x="13" y="32" width="14" height="11" rx="3"/>' +
      '<rect data-p="armR" x="3" y="17" width="7.5" height="25" rx="3.5"/><rect data-p="armL" x="29.5" y="17" width="7.5" height="25" rx="3.5"/>' +
      '<rect data-p="legR" x="12.5" y="44" width="7" height="33" rx="3.5"/><rect data-p="legL" x="20.5" y="44" width="7" height="33" rx="3.5"/></svg>';
    document.getElementById('hud').appendChild(dl);
  }
  const live = PL.alive && !PL.robot && B.active;
  dl.hidden = !live;
  if (live && PL.W) for (const e of dl.querySelectorAll('[data-p]')) { const w = PL.W[e.dataset.p], L = wLvl(w); e.setAttribute('class', 'w' + L + (w.b > 0.02 ? ' bl' : w.band && L ? ' bd' : '')); }
  const wb = live && !PL.downed ? worstBleed() : null;
  el.hidden = !wb;
  if (wb) { const ob = $('obj'), q = ob && !ob.hidden ? ob.getBoundingClientRect() : null; el.style.setProperty('top', q && q.height ? Math.round(q.bottom + 6) + 'px' : '', 'important'); if (!q || !q.height) el.style.removeProperty('top'); }   // под панелью задачи, а не поверх неё
  if (wb) { const more = WP.filter((k) => k !== wb && PL.W[k].b > 0.02).map((k) => WN[k]); el.textContent = '✚ ПЕРЕВЯЗАТЬ: ' + WN[wb] + ' — ' + BLV(PL.W[wb].b) + (more.length ? ' (ещё ' + more.length + ')' : ''); }
  const mb = $('bMed'); if (mb) mb.classList.toggle('alert', !!wb);
  updateMedBtn();
}
// упор оружия на укрытии: верх стенки/мешков/бруствера на уровне груди прямо перед стволом
HOOK.restAt = function () {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), ey = terrainH(P.x, P.z) + P.eye;
  if (PITS.length && P.stance === 0 && SS.pitAt(P.x, P.z)) return !SS.pitAt(P.x + fx * 1.25, P.z + fz * 1.25);   // локти на бруствере
  for (const d of [0.45, 0.7]) {
    const x = P.x + fx * d, z = P.z + fz * d;
    const th = terrainH(x, z); if (th > ey - 0.45 && th < ey - 0.08) return true;
    for (const cv of covers) {
      const dx = x - cv.c.x, dz = z - cv.c.z; if (dx * dx + dz * dz > 36) continue;
      const lx = dx * cv.u.x + dz * cv.u.z, lz = dx * cv.n.x + dz * cv.n.z;
      if (lx < cv.mn[0] - 0.05 || lx > cv.mx[0] + 0.05 || lz < cv.mn[2] - 0.12 || lz > cv.mx[2] + 0.12) continue;
      const top = cv.c.y + cv.mx[1]; if (top > ey - 0.62 && top < ey - 0.06) return true;
    }
  }
  return false;
};
function hurtPlayer(dmg, from, zone) {
  dmg *= dmgK(PL.team);
  if (!PL.alive || !B.active || (B.match && (PL.protT > B.t || B.match.phase !== 'live'))) return;
  if (PL.downed) { PL.hp = 0; playerDie(); return; }
  PL.hp -= dmg; PL.lastHit = B.t; SS.suppress(0.5); { const AC = SS.getAC(), R = AC && SS.SND.pick('body'); if (R) SS.playBuf(R.b, AC.currentTime, 0.9, 0.9 + Math.random() * 0.15, null, 0, { off: R.off, gun: true }); }
  // кровотечение (как в Squad): идёт, пока не перевяжешься или не перевяжет санитар
  if (!PL.robot && PL.hp > 0) {
    // куда попало: пуля — в свою часть тела, осколки — по 1–3 частям (чаще ноги и корпус)
    const was = PL.bleed || 0, z = zone && zone !== 'blast' ? (ZP[zone] || (WN[zone] ? zone : 'chest')) : null;
    if (z) woundAdd(z, dmg);
    else { const n = dmg > 40 ? 3 : dmg > 15 ? 2 : 1, pool = ['legL', 'legR', 'legL', 'legR', 'belly', 'chest', 'armL', 'armR', 'head']; for (let i = 0; i < n; i++) woundAdd(pool[(Math.random() * pool.length) | 0], dmg / n); }
    if (!B.match || ADVM()) woundSum(); else { for (const k of WP) PL.W[k].b = 0; PL.bleed = 0; }
    woundFx();
    const wb = worstBleed(); if (!was && wb) feed('Ранение: ' + WN[wb] + ' — ' + BLV(PL.W[wb].b) + '. Перевяжитесь или зовите санитара', 'bad');
    bleedUI();
  }
  if (S.vibro && navigator.vibrate) { try { navigator.vibrate(dmg > 30 ? 70 : 35); } catch (e) { /* ignore */ } }
  B.dmgA = Math.min(1, B.dmgA + dmg / 45);
  SHAKE.a += 0.02;
  if (from) B.dirs.push({ a: Math.atan2(from.x - P.x, -(from.z - P.z)) + P.yaw, t: 1.6 });
  if (PL.hp <= 0) { if (!PL.robot && dmg < 140) playerDown(); else playerDie(); }
  else if (PL.hp < 60 && !PL.calledMedic) { PL.calledMedic = true; feed('Вы ранены. Санитар идёт к вам', 'bad'); }
}
function hurtPlayerRobot(zone, E, from, dmgOverride) {
  if (!PL.alive || !B.active) return;
  const Z = PL.Z[zone];
  const kD = dmgK(PL.team);
  if (dmgOverride != null) { dmgOverride *= kD; Z.hp -= dmgOverride; Z.int = Math.max(0, Z.int - 0.2); B.dmgA = Math.min(1, B.dmgA + dmgOverride / 80); }
  else {
    const thr = Z.armor * Z.int;
    if (E > thr) { Z.hp -= (E - thr * 0.5) / 28 * kD; Z.int = Math.max(0, Z.int - 0.12); B.dmgA = Math.min(1, B.dmgA + 0.35); }
    else { Z.int = Math.max(0, Z.int - 0.045 * E / 1000); Z.hp -= E / 600; B.dmgA = Math.min(1, B.dmgA + 0.06); const AC = SS.getAC(); if (AC) SS.tone(AC.currentTime, rnd(2000, 3000), 0.1, 0.12, 'triangle', 1200); }
  }
  PL.lastHit = B.t; SHAKE.a += 0.01;
  if (from) B.dirs.push({ a: Math.atan2(from.x - P.x, -(from.z - P.z)) + P.yaw, t: 1.6 });
  HOOK.speedMul = PL.Z.legs.hp <= 0 ? 0.3 : PL.Z.legs.hp < PL.Z.legs.max * 0.4 ? 0.65 : 1;
  HOOK.dispMul = PL.Z.armR.hp <= 0 ? 4 : PL.Z.armR.hp < PL.Z.armR.max * 0.4 ? 1.8 : 1;
  PL.hp = Math.max(0, PL.Z.torso.hp / PL.Z.torso.max * 100);
  if (PL.Z.torso.hp <= 0 || PL.Z.head.hp <= -40) playerDie();
}
function playerDie() {
  if (!PL.alive) return;
  PL.alive = false; PL.hp = 0; HOOK.dead = true; B.deadT = 0; PL.downed = false; HOOK.speedMul = 1;
  if (B.mounted) dismount();
  SS.setAim('hip');
  if (B.match) { if (ADVM()) advPlayerDead(); else matchKill(PL); return; }
  feed(PL.robot ? 'Ваш робот уничтожен' : 'Вы тяжело ранены и выбыли из боя', 'bad'); { const w = whoHit(); if (w && !PL.robot) { B.killedBy = w; feed('Вас достал: ' + w, 'bad'); } }
}
function playerZoneHit(p0, p1) {
  const dx = p1.x - p0.x, dz = p1.z - p0.z, dy = p1.y - p0.y;
  const L2 = dx * dx + dz * dz;
  let t = L2 > 1e-9 ? ((P.x - p0.x) * dx + (P.z - p0.z) * dz) / L2 : 0; t = clamp(t, 0, 1);
  const cx = p0.x + dx * t - P.x, cz = p0.z + dz * t - P.z, hd = Math.hypot(cx, cz);
  if (hd > (PL.robot ? 0.55 : 0.32)) return null;
  const base = B.veh ? seatPos(B.veh.v, B.veh.seat, _v3).y : camera.position.y - P.eye;
  const H = B.veh ? (B.veh.seat === 'gun' && B.veh.v.K.open ? 1.7 : 1.12) : P.eye + (PL.robot ? 0.25 : 0.14);
  const h = p0.y + dy * t - base; if (h < 0 || h > H) return null;
  const f = h / H, lat = cx * PL.right.x + cz * PL.right.z;
  let zone;
  if (PL.robot) zone = f > 0.86 ? 'head' : f > 0.5 ? (Math.abs(lat) > 0.34 ? (lat > 0 ? 'armR' : 'armL') : 'torso') : 'legs';
  else { const sd = lat > 0 ? 'R' : 'L'; zone = f > 0.87 ? 'head' : f > 0.62 ? (Math.abs(lat) > 0.2 ? 'farm' + sd : 'torso') : f > 0.5 ? (Math.abs(lat) > 0.22 ? 'farm' + sd : 'pelvis') : f > 0.26 ? 'thigh' + sd : 'shin' + sd; if (zone === 'head' && hd > 0.13) return null; }
  return { t, zone };
}

/* ================= взрыв ================= */
const fxLight = new THREE.PointLight(0xffa046, 0, 140, 2); fxLight.visible = (SS.Q && SS.Q.sh) ? true : false; scene.add(fxLight);
let fxL = 0;
function flashLight(p, k) { if (!fxLight.visible) return; if (k >= fxL || p.distanceTo(camera.position) < fxLight.position.distanceTo(camera.position)) fxLight.position.copy(p); fxL = Math.max(fxL, k); }
// очаги огня после взрывов
const fires = [];
function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i]; f.t -= dt; f.acc += dt;
    if (f.t <= 0) { fires.splice(i, 1); continue; }
    if (f.acc > 0.09) { f.acc = 0; const k = Math.min(1, f.t / 4);
      SS.fxGlow(_v.set(f.pos.x + gauss() * 0.6, f.pos.y + 0.2, f.pos.z + gauss() * 0.6), Math.random() < 0.5 ? 0xff7a26 : 0xffb347, 0.7 * k, 0.15, 0.6, _v2.set(gauss() * 0.3, 1.6, gauss() * 0.3), 0.95, 0, 0, 0);
      if (Math.random() < 0.18) SS.fxPuff(_v.set(f.pos.x, f.pos.y + 1, f.pos.z), 0x2e2a26, 0.8, 4, 5, _v2.set(0, 1.4, 0), 0.5 * k); }
    for (const u of units) if (u.alive && !isBot(u) && Math.abs(u.pos.x - f.pos.x) < 1.8 && Math.abs(u.pos.z - f.pos.z) < 1.8) { hurtHuman(u, 4 * dt, '', null, true); if (u.state !== 'move') { const d = _v.set(u.pos.x - f.pos.x, 0, u.pos.z - f.pos.z); if (d.lengthSq() < 0.01) d.set(1, 0, 0); d.normalize(); sendTo(u, null, 0, u.pos.clone().addScaledVector(d, 4.5)); u.run = true; } }
    if (PL.alive && !PL.robot && Math.abs(PL.pos.x - f.pos.x) < 1.4 && Math.abs(PL.pos.z - f.pos.z) < 1.4) hurtPlayer(7 * dt, f.pos);
  }
}
const EXB = { n: 0, t: 0, snd: 0 };
// разрыв 23–30-мм снаряда: вспышка, искры, облачко пыли и короткий хлопок
function shellFx(pt, power, ground, q) {
  const D = pt.distanceTo(camera.position), k = 0.7 + power;
  SS.fxGlow(_v.copy(pt).setY(pt.y + 0.3), 0xffe2a8, 1.4 * k, 2.6 * k, 0.09, null, 1, 0, 0, 5);
  if (ground) { SS.fxPuff(pt, 0x8f7f60, 0.5 * k, 2.3 * k, 0.9, _v2.set(gauss() * 0.6, 2.4, gauss() * 0.6), 0.7, 0, 0, 0); if (q > 0.6 && D < 350) for (let i = 0; i < 2; i++) SS.fxPuff(pt, 0x3a3025, 0.25, 0.35, 1, _v2.set(gauss() * 3, rnd(4, 8), gauss() * 3), 1, 1, terrainH(pt.x, pt.z), 1); }
  else SS.fxPuff(pt, 0x4a4640, 0.4 * k, 1.6 * k, 0.8, null, 0.6, 0, 0, 0);
  const AC = SS.getAC(); if (AC && AC.currentTime > EXB.snd) { EXB.snd = AC.currentTime + 0.11; const R = SS.SND.pick('bigf'), v = clamp(60 * (0.3 + power) / (D + 40), 0.05, 0.9); if (R) SS.playBuf(R.b, AC.currentTime + D / 343, 1.5 * v, 0.7 + Math.random() * 0.2, clamp(7000 / (1 + D / 120), 500, 7000), 0, { off: R.off, bus: SS.getGun() }); }
  SHAKE.a += clamp(power / (D + 4), 0, 0.05);
}
function explode(pt, power, opts) {
  opts = opts || {}; if (B.op && B.op.def.boom) B.op.def.boom(B.op, pt, power, opts);
  // частые взрывы (залп НАР, очередь): чем их больше за последнюю секунду, тем меньше клубов на каждый
  EXB.n = EXB.n * Math.exp(-Math.max(0, B.t - EXB.t) * 1.6) + (opts.lite ? 0.25 : 1); EXB.t = B.t; const q = clamp(1.35 - EXB.n * 0.16, 0.35, 1), sl = opts.quick ? 0.45 : 1;
  if (opts.lite) shellFx(pt, power, opts.ground !== false, q); else {
  flashLight(_v.copy(pt).setY(pt.y + 1.5), 3.5 * power);
  { const dd = pt.distanceTo(camera.position); if (dd < 45 && PL.alive) SS.suppress(power * (1 - dd / 45) * 0.9); }
  if (opts.ground !== false && power >= 1.1 && Math.random() < 0.2 && fires.length < 12 && terrainH(pt.x, pt.z) > -0.5 && !inTrench(pt)) fires.push({ pos: pt.clone(), t: rnd(14, 26), acc: 0 });
  if (opts.ground !== false) {
    // кольцо пыли и столб дыма
    for (let i = 0, m = Math.round(9 * q); i < m; i++) { const a = i / m * TAU + Math.random() * 0.3; SS.fxPuff(pt, 0x9a8a68, 0.8 * power, 3.4 * power, rnd(1.4, 2.4), _v2.set(Math.cos(a) * 8 * power, 0.5, Math.sin(a) * 8 * power), 0.65, 0, 0, 0); }
    SS.fxPuff(_v.copy(pt).setY(pt.y + 1.5), 0x2b2622, 2 * power, 7 * power, 5.5 * sl, _v2.set(0, 2.2, 0), 0.7);
  }
  const dist = pt.distanceTo(camera.position);
  const up = _v.copy(pt); up.y += 0.4 * power;
  SS.fxGlow(up, 0xfff0c8, 2.5 * power, 6 * power, 0.18, null, 1, 0, 0, 6);
  SS.fxGlow(up, 0xff8a2a, 2 * power, 5 * power, 0.5, null, 1, 0, 0, 4);
  if (isNight()) SS.fxGlow(up, 0xff7a20, 8 * power, 14 * power, 0.35, null, 0.55, 0, 0, 0);
  if (opts.ground !== false) {
    SS.spawnPuff(pt, 0x8a7a5c, 3.5 * power, 3.2 * (sl < 1 ? 0.6 : 1), Math.round((3 + 2 * power) * q), 1.3, 1.4 * power);
    const fl = terrainH(pt.x, pt.z);
    for (let i = 0; i < Math.round(4 * power * q); i++) SS.fxPuff(pt, 0x3a3025, rnd(0.25, 0.6), rnd(0.2, 0.5), rnd(1.5, 2.6), _v2.set(gauss() * 4 * power, rnd(5, 13) * Math.sqrt(power), gauss() * 4 * power), 1, 1, fl, 1);
    if (power >= 0.8) {
      const c = new THREE.Mesh(craterGeo, craterMat); const r = 1.4 * power + 0.6;
      c.scale.set(r * 2, 1, r * 2); c.position.set(pt.x, terrainH(pt.x, pt.z) + 0.04, pt.z); c.rotation.y = Math.random() * TAU; c.receiveShadow = SHD;
      scene.add(c); craters.push(c); if (craters.length > 70) scene.remove(craters.shift());
    }
  }
  SS.spawnPuff(_v.copy(pt).add(_v2.set(0, 1, 0)), 0x37332e, 4 * power, 6 * sl, Math.round((2 + 2 * power) * q), 2.0, 1.0);
  boom(dist, power);
  SHAKE.a += clamp(power * 1.4 / (dist + 4), 0, 0.12);
  if (dist < 10 * power && PL.alive) ring(1);
  }
  if (opts.noDamage) return;
  if (VEH.length) vehBlast(pt, power, opts);
  B.curWeap = opts.weap || (opts.by === 'player' ? 'boom' : null);
  const R = 4 + 4.5 * power;
  for (const u of units) if (u.down && !u.alive && !u.dead && !u.evac && u.pos.distanceTo(pt) < R * 0.45) killDowned(u, 'blast', opts.by);
  const ffTeam = B.match && opts.owner ? opts.owner.team : null;
  for (const u of units) {
    if (!u.alive || (ffTeam && u.team === ffTeam && u !== opts.owner)) continue;
    const c = _v2.set(u.pos.x, u.pos.y + (isBot(u) ? 1.2 : 0.9), u.pos.z);
    const d = c.distanceTo(pt); if (d > R) continue;
    let k = Math.pow(1 - d / R, 1.5);
    if (u.veh) k *= vHid(u) ? u.veh.K.blast : 0.8;
    const dir = new V3().subVectors(u.pos, pt).setY(0.3).normalize();
    if (!isBot(u)) {
      if (coveredFrom(u.pos, pt)) k *= u.crouch > 0.5 ? 0.15 : PITS.length && SS.pitAt(u.pos.x, u.pos.z) ? 0.45 : 1;
      if (B.match) { u.lastAtk = opts.owner || (opts.by === 'player' ? PL : null); u.lastWeap = opts.weap === 'mine' ? 'мина' : opts.weap === '2a42' || opts.weap === 'gsh30' ? '30 мм' : opts.weap === 'atgm' ? 'ПТУР' : opts.weap === 'nar' ? 'НАР' : opts.weap === 'grenade' ? 'граната' : opts.weap === 'fpv' || opts.weap === 'fpvh' ? 'FPV-дрон' : opts.weap === 'mortar' || opts.weap === 'art' ? 'миномёт' : 'РПГ'; u.lastZone = 'blast'; if (opts.by === 'player') u.plHitT = B.t; }
      hurtHuman(u, 140 * power * k, opts.by, dir, true);
      u.supp += 4;
    } else {
      for (const z in u.Z) {
        if (u.gone.has(z) || !u.alive) continue;
        const low = z.startsWith('shin') || z.startsWith('thigh') ? 1.3 : 1;
        partDamage(u, z, 38 * power * k * low * rnd(0.7, 1.3), 0.22 * k * power, opts.by, dir);
      }
      u.stagger = Math.min(1.5, u.stagger + k * power * 1.5);
    }
  }
  for (const u of units) if (u.alive && u.squad && u.pos.distanceTo(pt) < 35) u.squad.underFire = B.t;
  if (opts.direct) {
    const u = opts.direct.u;
    if (u.alive && isBot(u)) partDamage(u, opts.direct.zone === 'gun' ? 'farmR' : opts.direct.zone, 420, 1, opts.by, new V3(0, 0, -1));
  }
  if (PL.alive && B.active && !(ffTeam && ffTeam === PL.team && opts.owner !== PL)) {
    const d = pt.distanceTo(_v2.set(P.x, PL.pos.y + 0.9, P.z));
    if (d < R) {
      let k = Math.pow(1 - d / R, 1.5); if (P.eye < 1.2 && coveredFrom(PL.pos, pt)) k *= 0.15; else if (P.eye < 1.2 && inTrench(PL.pos)) k *= 0.3; else if (PITS.length && SS.pitAt(P.x, P.z) && coveredFrom(PL.pos, pt)) k *= 0.45; if (indoorAt(PL.pos) && !indoorAt(pt)) k *= 0.25; if (B.veh) k *= B.veh.seat === 'gun' && B.veh.v.K.open ? 0.8 : B.veh.v.K.blast;
      if (PL.robot) ['torso', 'legs', 'armL', 'armR', 'head'].forEach((z) => hurtPlayerRobot(z, 0, pt, 55 * power * k));
      else { { PL.atkT = B.t; PL.lastAtk = opts.owner || (opts.by === 'player' ? PL : null); PL.lastWeap = opts.weap === 'grenade' ? 'граната' : opts.weap === 'fpv' || opts.weap === 'fpvh' ? 'FPV-дрон' : opts.weap === 'mortar' || opts.weap === 'art' ? 'миномёт' : 'РПГ'; PL.lastZone = 'blast'; } hurtPlayer(130 * power * k, pt, 'blast'); }
    }
  }
  B.curWeap = null;
  if (B.active && pt.distanceTo(_v.set(0, pt.y, HILL.cz)) < 260) raiseAlarm('взрыв на высоте');
}

/* ================= попадания (хук ядра) ================= */
const _inv = new THREE.Matrix4(), _la = new V3(), _lb = new V3();
function obbT(hb, mw, p0, p1) {
  _inv.copy(mw).invert();
  _la.copy(p0).applyMatrix4(_inv); _lb.copy(p1).applyMatrix4(_inv);
  let t0 = 0, t1 = 1;
  const s = [_la.x, _la.y, _la.z], e = [_lb.x - _la.x, _lb.y - _la.y, _lb.z - _la.z];
  for (let i = 0; i < 3; i++) {
    const mn = hb[i] - hb[i + 3], mx = hb[i] + hb[i + 3];
    if (Math.abs(e[i]) < 1e-9) { if (s[i] < mn || s[i] > mx) return null; continue; }
    let a = (mn - s[i]) / e[i], b = (mx - s[i]) / e[i];
    if (a > b) { const t = a; a = b; b = t; }
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return t0;
}
function segSphere(c, r, p0, p1) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z, L2 = dx * dx + dy * dy + dz * dz;
  let t = L2 > 0 ? ((c.x - p0.x) * dx + (c.y - p0.y) * dy + (c.z - p0.z) * dz) / L2 : 0; t = clamp(t, 0, 1);
  const ex = p0.x + dx * t - c.x, ey = p0.y + dy * t - c.y, ez = p0.z + dz * t - c.z;
  return ex * ex + ey * ey + ez * ez <= r * r;
}
function unitHitTest(u, p0, p1) {
  if (!segSphere(u.bc, isBot(u) ? 1.9 : 1.2, p0, p1)) return null;
  let best = null;
  for (const p of u.rig.parts) {
    if (!p.hbs || u.gone.has(p.zone)) continue;
    for (const hb of p.hbs) { const t = obbT(hb, p.o.matrixWorld, p0, p1); if (t != null && (!best || t < best.t)) best = { t, zone: p.zone }; }
  }
  if (best) best.pt = new V3().lerpVectors(p0, p1, best.t);
  return best;
}
HOOK.collide = function (b, p0, p1) {
  if (!B.active) return null;
  let best = null;
  for (const d of DRN.air) { if (d.team === b.team || d.dead) continue; const t = segT(d.pos, 0.55, p0, p1); if (t != null && (!best || t < best.t)) best = { t, fn: () => { SS.killBullet(b, null); droneDown(d, b.player); } }; }
  if (b.team !== PL.team && !b.cracked && PL.alive && !b.player) {
    if (segSphere(plEye(), 3, p0, p1)) { b.cracked = true; if (b.v.length() > 360) SS.sndCrack(0.7); PL.suppT = B.t; SS.suppress(b.rf.g > 30 ? 0.4 : 0.22); if (b.owner) know(PL, b.owner, 0.25); }
  }
  // подавление: пуля прошла рядом с головой — пригнуться, и понять, откуда стреляют
  gridQuery(p0, p1, 3, _cand);
  for (const u of _cand) {
    if (!u.alive || u.team === b.team || Math.abs(u.pos.z - p1.z) > 2.5 || Math.abs(u.pos.x - p1.x) > 2.5) continue;
    _v.set(u.pos.x, u.pos.y + 1.4, u.pos.z);
    if (segSphere(_v, 1.6, p0, p1)) { u.supp += isBot(u) ? (B.scen === 'att' ? 0.35 : 0.05) : 0.3; fearFrom(u, b); if (b.owner && b.owner.alive) know(u, b.owner, 0.12); else if (b.player) know(u, PL, 0.12); }
  }
  const st = staticHit(p0, p1);
  if (st != null) best = { t: st, fn: () => hitStatic(b, new V3().lerpVectors(p0, p1, st)) };
  if (VEH.length) { const vh = vehSeg(p0, p1, b.player ? B.veh && B.veh.v : b.owner && b.owner.veh); if (vh && (!best || vh.t < best.t)) best = { t: vh.t, veh: vh.v, fn: () => vehBullet(vh.v, b, new V3().lerpVectors(p0, p1, vh.t), vh.bi) }; }
  for (const u of _cand) {
    if ((!u.alive && !(u.down && !u.dead && !u.evac)) || u.surrendered || u === b.owner || (B.match && u.team === b.team) || vHid(u)) continue;
    if ((u.pos.z - p0.z > 2.6 && u.pos.z - p1.z > 2.6) || (u.pos.z - p0.z < -2.6 && u.pos.z - p1.z < -2.6)) continue;
    if ((u.pos.x - p0.x > 2.6 && u.pos.x - p1.x > 2.6) || (u.pos.x - p0.x < -2.6 && u.pos.x - p1.x < -2.6)) continue;
    const h = unitHitTest(u, p0, p1);
    if (h && (!best || h.t < best.t)) best = { t: h.t, pit: PITS.length > 0 && !!SS.pitAt(u.pos.x, u.pos.z), fn: () => bulletHitsUnit(b, u, h) };
  }
  if (PL.alive && !b.player && b.team !== PL.team) {
    const h = playerZoneHit(p0, p1);
    if (h && (!best || h.t < best.t)) best = { t: h.t, pit: PITS.length > 0 && !!SS.pitAt(P.x, P.z), fn: () => {
      const v = b.v.length(), E = 0.5 * b.rf.g / 1000 * v * v;
      if (PL.robot) { sparks(new V3().lerpVectors(p0, p1, h.t), 2, 0.2); hurtPlayerRobot(h.zone, E, b.origin); }
      else { PL.lastAtk = b.owner || null; PL.lastWeap = (b.rf && b.rf.name) || ''; PL.lastZone = h.zone; PL.atkT = B.t; hurtPlayer(humanDamage(h.zone, E) * 0.7, b.origin, h.zone); }
      SS.killBullet(b, null);
    } };
  }
  return best;
};
function fearFrom(u, b) {
  const src = b.owner && b.owner.alive ? b.owner.pos : b.player ? PL.pos : null;
  if (src) { if (!u.fear) u.fear = new V3(); u.fear.copy(src); } else if (b.v) { if (!u.fear) u.fear = new V3(); u.fear.copy(u.pos).addScaledVector(b.v, -0.3); }
  u.fearT = B.t;
}
function hitStatic(b, pt) {
  SS.killBullet(b, pt, false);
  if (!b.player && PL.alive && b.team !== PL.team && pt.distanceTo(camera.position) < 4) SS.suppress(0.18);
  for (const u of units) if (u.alive && u.team !== b.team && Math.abs(u.pos.x - pt.x) < 3 && Math.abs(u.pos.z - pt.z) < 3.5) { u.supp += isBot(u) ? 0.1 : 0.7; fearFrom(u, b); }
}
function bulletHitsUnit(b, u, h) {
  const v = b.v.length(), E = 0.5 * b.rf.g / 1000 * v * v;
  SS.killBullet(b, null);
  const dir = b.v.clone().normalize();
  if (!isBot(u) && !u.alive) { SS.spawnPuff(h.pt, 0x6b0d0d, 0.3, 0.5, 1, 0.1, 0.03); if (b.player || b.aimDown || Math.random() < 0.3) killDowned(u, 'finish', b.player ? 'player' : ''); else u.downT -= 3; return; }
  if (!isBot(u)) {
    SS.spawnPuff(h.pt, 0x6b0d0d, 0.3, 0.5, 1, 0.1, 0.03);
    u.hitBy = b.owner ? [Math.round(b.owner.pos.distanceTo(u.pos)), b.owner.cls, h.zone, b.owner.veh ? b.owner.veh.kind + b.owner.veh.team : ''] : null;
    if (B.match) { u.lastAtk = b.player ? PL : b.owner || null; u.lastWeap = (b.rf && b.rf.name) || ''; u.lastZone = h.zone; if (b.player) u.plHitT = B.t; }
    if (b.player) { HM.t = 0.25; HM.kind = 'pen'; B.hitsE++; }
    const was0 = u.alive;
    staffHit(u, b.player ? PL : b.owner);
    hurtHuman(u, humanDamage(h.zone, E) * (u.vip && !b.player ? 0.15 : 1), b.player ? 'player' : '', dir, false);
    if (was0 && !u.alive && b.owner && PL.squad && b.owner.squad === PL.squad) B.trioKills++;
    if (b.owner && b.owner.alive) know(u, b.owner, 0.5);
  } else {
    if (b.player) B.hitsE++;
    const was = u.alive;
    robotBullet(u, h.zone, E, b, h.pt);
    if (was && !u.alive && b.owner && PL.squad && b.owner.squad === PL.squad) B.trioKills++;
  }
}
HOOK.rayUnits = function (o, dir, maxD) {
  if (!B.active) return Infinity;
  const p1 = new V3().copy(o).addScaledVector(dir, maxD);
  let best = Infinity;
  for (const u of units) {
    if (!u.alive && !u.down) continue;
    const h = unitHitTest(u, o, p1);
    if (h && h.t * maxD < best) best = h.t * maxD;
  }
  const st = staticHit(o, p1);
  if (st != null && st * maxD < best) best = st * maxD;
  return best;
};

/* ================= ракеты ================= */
const rockets = [];
const rkBody = new THREE.CylinderGeometry(0.035, 0.035, 0.55, 8); rkBody.rotateX(Math.PI / 2);
const rkHead = new THREE.ConeGeometry(0.045, 0.22, 8); rkHead.rotateX(-Math.PI / 2); rkHead.translate(0, 0, -0.38);
const rkM = new THREE.MeshLambertMaterial({ color: 0x4f5a3a }), rkM2 = new THREE.MeshLambertMaterial({ color: 0x3a3f33 });
function rocketMesh() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(rkBody, rkM2)); g.add(new THREE.Mesh(rkHead, rkM));
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: SS.glowTex, color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  fl.scale.set(0.6, 0.6, 1); fl.position.z = 0.35; g.add(fl); g.userData.fl = fl;
  return g;
}
function launchRocket(origin, dir, team, player, owner, smoke) {
  const r = { p: origin.clone(), v: dir.clone().normalize().multiplyScalar(117), t: 0, team, player, owner: owner || null, mesh: rocketMesh(), acc: 0, sm: 0, smoke: !!smoke };
  scene.add(r.mesh); rockets.push(r);
  const dist = origin.distanceTo(camera.position);
  const AC = SS.getAC();
  if (AC) { const t = AC.currentTime + dist / 343, v = clamp(20 / (dist + 20), 0.05, 1); SS.noiseHit(t, 0.4, 'lowpass', 700, 0.9 * v); SS.noiseHit(t + 0.05, 1.0, 'bandpass', 900, 0.4 * v, 1); }
  const air = B.veh && B.veh.v.K.air;   // из вертолёта — короткий выхлоп, не застилает обзор
  if (player) { SHAKE.a += air ? 0.006 : 0.02; if (air) SS.spawnPuff(origin.clone().addScaledVector(dir, -2.2), 0xcfc8b8, 1.1, 0.7, 1, 0.2, 0.3); else SS.spawnPuff(origin.clone().addScaledVector(dir, -2.2), 0xcfc8b8, 2.2, 2.5, 5, 0.4, 0.6); PL.firedT = B.t; }
  if (owner) owner.firedT = B.t;
}
HOOK.launchRocket = (o, d, team, player, smoke) => launchRocket(o, d, team, player, null, smoke);
// ===== ГП-25: ВОГ-25 — навесом, без двигателя, 76 м/с; прицел-дальномер сам ставит угол возвышения по точке взгляда =====
const VOG_V = 76;
function glElev(D, dy, V) {   // угол над горизонтом для попадания в точку на дальности D и превышении dy (без сопротивления)
  const v2 = (V || VOG_V) * (V || VOG_V), g = 9.81, disc = v2 * v2 - g * (g * D * D + 2 * dy * v2);
  return disc < 0 ? Math.PI / 4 : Math.atan((v2 - Math.sqrt(disc)) / (g * D));
}
const _ar0 = new V3(), _ar1 = new V3();
function aimRange(org, dir, max) {   // дальность до земли/постройки по линии взгляда
  for (let d = 4; d < max; d += 2) {
    const x = org.x + dir.x * d, y = org.y + dir.y * d, z = org.z + dir.z * d;
    if (y <= terrainH(x, z) + 0.05) return d;
    if (d > 24 && (d & 3) === 0) for (const u of units) { if (!u.alive || Math.abs(u.pos.x - x) > 1.3 || Math.abs(u.pos.z - z) > 1.3) continue; const hy = y - u.pos.y; if (hy > -0.3 && hy < 2.1) return d; }   // на кого смотрим
    if (staticHit(_ar0.set(org.x + dir.x * (d - 2), org.y + dir.y * (d - 2), org.z + dir.z * (d - 2)), _ar1.set(x, y, z)) != null) return d;
  }
  return max;
}
function launchGL(origin, aimDir, team, player, owner, tgt, V) {
  const a = aimDir.clone().normalize(), VV = V || VOG_V, MX = VV > 100 ? 1500 : 420;
  let D, dy;
  if (tgt) { D = Math.hypot(tgt.x - origin.x, tgt.z - origin.z); dy = tgt.y - origin.y; }
  else { const R = aimRange(origin, a, MX); D = R * Math.hypot(a.x, a.z); dy = a.y * R; }
  D = clamp(D, 8, MX);
  const el = glElev(D, dy, VV) + (player ? (VV > 100 ? gauss() * 0.004 : 0) : gauss() * 0.012), h = Math.hypot(a.x, a.z) || 1;
  const d = new V3(a.x / h * Math.cos(el), Math.sin(el), a.z / h * Math.cos(el));
  if (VV > 100) { d.x += gauss() * 0.006; d.z += gauss() * 0.006; }
  const r = { p: origin.clone(), v: d.multiplyScalar(VV), t: 0, team, player, owner: owner || null, mesh: rocketMesh(), acc: 0, sm: 0, gl: true };
  r.mesh.scale.setScalar(0.3); r.mesh.userData.fl.visible = false;
  scene.add(r.mesh); rockets.push(r);
  const dist = origin.distanceTo(camera.position), AC = SS.getAC();
  if (AC) SS.noiseHit(AC.currentTime + dist / 343, 0.12, 'lowpass', 400, clamp(14 / (dist + 14), 0.04, 0.8));
  if (player) { PL.firedT = B.t; if (isFriend(team) && (VV < 100 || B.t - (B.aglSay || 0) > 2.5)) { B.aglSay = B.t; feed((VV > 100 ? 'АГС: прицел ' : 'ВОГ: дальность ') + Math.round(D) + ' м', 'me'); } }
  if (owner) { owner.firedT = B.t; }
  return r;
}
HOOK.launchGL = (o, d, team, player, V) => launchGL(o, d, team, player, null, null, V);
HOOK.say = (t) => feed(t, 'bad');
// переносной ПТРК: ракета по проводам идёт в точку прицела стрелка (игрок) или на цель (расчёт ИИ)
function launchPtrk(org, dir, team, player, owner, tgt) {
  launchRocket(org, dir, team, player, player ? null : owner);
  const r = rockets[rockets.length - 1]; r.atgm = { v: null, player, tgt: tgt || null, own: player ? null : owner, org: org.clone() }; r.v.setLength(70); atgmAlert(tgt);
  if (player) feed('ПТУР — пуск! Держите прицел на цели до попадания', 'me');
  else if (B.veh && tgt === B.veh.v) feed(B.veh.v.K.air ? 'По нам пуск ПТУР! Уходите на скорости!' : 'По нам пуск ПТУР! Дым и манёвр!', 'bad');
  else if (owner && isFriend(team) && Math.random() < 0.6) feed('Расчёт ПТРК: пуск по ' + (tgt && tgt.K ? tgt.K.name : 'огневой точке'), 'me');
  return r;
}
HOOK.launchPtrk = (o, d) => { if (rockets.some((r) => r.atgm && r.atgm.player && !r.atgm.v)) { feed('ПТУР: ракета ещё в полёте — ведите её', 'bad'); const t = SS.curTur(); t.ammo++; return; } launchPtrk(o, d, PL.team, true, null, null); };
// ПТУР «Конкурс»: полуавтоматическое наведение по проводам — ракета идёт в точку, куда смотрит прицел наводчика
function launchAtgm(v, player, tgt) {
  if (!v.alive || v.atgm <= 0) return false;
  v.g.updateMatrixWorld(true);
  const org = v.tur.localToWorld(new V3(0.32, 0.8, -1.05)), gun = v.crew.gun;
  let dir;
  if (player) dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  else { const tp = tgt.pos.clone(); tp.y += 1.2; dir = tp.sub(org).normalize(); dir.y += 0.03; }
  launchRocket(org, dir, v.team, player, player ? null : gun);
  const r = rockets[rockets.length - 1]; r.atgm = { v, player, tgt: tgt || null }; r.selfV = v; r.v.setLength(70); atgmAlert(tgt);
  v.atgm--; v.atgmT = B.t + rnd(9, 13);
  if (player) feed('ПТУР — пуск! Держите марку на цели до попадания (' + v.atgm + ' осталось)', 'me');
  else if (B.veh && tgt === B.veh.v) feed(B.veh.v.K.air ? 'По нам пуск ПТУР! Уходите на скорости!' : 'По нам пуск ПТУР! Дым и манёвр!', 'bad');
  else if (isFriend(v.team) && Math.random() < 0.5) feed(v.K.name + ': пуск ПТУР по ' + tgt.K.name, 'me');
  return true;
}
const _aq = new V3();
// экипаж ИИ заметил пуск — через полсекунды-секунду отстреливает «Тучу» (не всегда успевает)
function atgmAlert(t) { if (t && t.K && t.alive && !t.K.air && t.smk > 0 && t.crew.drive && t.crew.drive !== PL && !(B.veh && B.veh.v === t) && Math.random() < 0.6) t.smkAt = B.t + rnd(0.4, 1.1); }
function atgmStep(r, dt) {
  const A = r.atgm, v = A.v; let aim = null;
  const wire = v ? v.alive && VEH.includes(v) && r.p.distanceTo(v.pos) < 4000 : (A.player ? PL.alive && SS.curRifle().atgm : A.own && A.own.alive && !A.own.down) && r.p.distanceTo(A.org) < 2000;
  if (wire && !v && A.player) { _aq.set(0, 0, -1).applyQuaternion(camera.quaternion); aim = camera.position.clone().addScaledVector(_aq, r.p.distanceTo(camera.position) + 70); }
  else if (wire && !v && A.tgt && (A.tgt.K ? A.tgt.alive : A.tgt.alive !== false)) { if (!(flying(A.tgt) && A.tgt.vel.length() > 14)) { aim = A.tgt.pos.clone(); aim.y += A.tgt.K ? 1.1 : 0.9; } }
  else if (wire && A.player && B.veh && B.veh.v === v && B.veh.seat === 'gun') { _aq.set(0, 0, -1).applyQuaternion(camera.quaternion); aim = camera.position.clone().addScaledVector(_aq, r.p.distanceTo(camera.position) + 70); }
  else if (wire && !A.player && v && v.crew.gun && v.crew.gun.alive && A.tgt && A.tgt.alive && !(flying(A.tgt) && A.tgt.vel.length() > 14)) { aim = A.tgt.pos.clone(); aim.y += 1.1; }
  // ИИ-наводчик не видит цель (дым, складка) — держит последнюю точку, ракета уходит мимо сманеврировавшей машины
  if (aim && !A.player && A.tgt) {
    if ((A.vt = (A.vt || 0) - dt) <= 0) {
      A.vt = 0.15; const o = v ? v.tur.getWorldPosition(new V3()) : A.org.clone(); if (!v) o.y += 0.2;
      const hid = smokeBetween(o, aim) > 0.55 || !los(o, aim, v, A.tgt);
      if (hid && !A.lost) { A.lost = aim.clone().add(_aq.set(gauss() * 2.4, Math.random() * 1.2, gauss() * 2.4)); } else if (!hid) A.lost = null;
    }
    if (A.lost) aim = A.lost.clone();
  }
  const sp = lerp(70, 208, clamp(r.t / 0.7, 0, 1)), d = r.v.clone().normalize();
  if (aim && r.t > 0.25) { const want = aim.sub(r.p).normalize(), ang = d.angleTo(want), mx = 1.5 * dt; if (ang > 1e-5) d.lerp(want, Math.min(1, mx / ang)).normalize(); }
  else if (!aim) d.y -= 0.12 * dt;
  r.v.copy(d).multiplyScalar(sp); r.p.addScaledVector(r.v, dt); r.t += dt;
}
HOOK.vehAtgmBtn = function () {
  if (B.active && B.veh && B.veh.v.K.air) { heliSalvo(B.veh.v); return true; }
  if (!B.veh || B.veh.seat !== 'gun' || !B.veh.v.K.atgm) return false;
  const v = B.veh.v;
  if (v.atgm <= 0) { feed('ПТУР: ракет нет — пополнение на базе', 'bad'); return true; }
  if (rockets.some((r) => r.atgm && r.atgm.v === v)) { feed('ПТУР: ракета ещё в полёте — ведите её', 'bad'); return true; }
  if (B.t < (v.atgmT || 0) - 6) { feed('ПТУР: перезарядка пусковой', 'bad'); return true; }
  launchAtgm(v, true, null); return true;
};
const RK_K = 0.0006;
function rocketStep(r, dt) {
  const v = r.v, sp = v.length();
  const w = SS.windAt(r.p.z, SS.getSimT());
  const rx = v.x - w[0], rz = v.z - w[1], rs = Math.sqrt(rx * rx + v.y * v.y + rz * rz);
  const k = RK_K * COND.rho / 1.225 * rs;
  let ax = -k * rx, ay = -k * v.y - 9.81, az = -k * rz;
  if (r.t > 0.06 && r.t < 0.56) {
    ax += v.x / sp * 390; ay += v.y / sp * 390; az += v.z / sp * 390;
    const wd = (w[0] * v.x + w[1] * v.z) / sp;
    ax -= (w[0] - v.x / sp * wd) * 2.2; az -= (w[1] - v.z / sp * wd) * 2.2;
  }
  v.x += ax * dt; v.y += ay * dt; v.z += az * dt;
  r.p.addScaledVector(v, dt);
  r.t += dt;
}
const _rp0 = new V3();
function updateRockets(dt) {
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.acc += dt;
    let hit = null;
    while (r.acc >= 0.004 && !hit) {
      r.acc -= 0.004;
      _rp0.copy(r.p); if (r.atgm) atgmStep(r, 0.004); else if (r.gl) { r.v.y -= 9.81 * 0.004; r.p.addScaledVector(r.v, 0.004); r.t += 0.004; } else rocketStep(r, 0.004);
      const p0 = _rp0, p1 = r.p;
      let best = null;
      if (B.active) {
        const st = staticHit(p0, p1); if (st != null) best = { t: st };
        if (VEH.length) { const vh = vehSeg(p0, p1, r.selfV || (r.owner && r.owner.veh)); if (vh && (!best || vh.t < best.t)) best = { t: vh.t, veh: vh.v, bi: vh.bi }; }
        for (const u of units) {
          if (!u.alive || u === r.owner || (B.match && u.team === r.team) || (r.t < 0.3 && u.team === r.team) || vHid(u)) continue;
          if (Math.abs(u.pos.z - p1.z) > 3 || Math.abs(u.pos.x - p1.x) > 3) continue;
          const h = unitHitTest(u, p0, p1);
          if (h && (!best || h.t < best.t)) best = { t: h.t, u, zone: h.zone };
        }
        if (r.team !== PL.team && PL.alive) { const h = playerZoneHit(p0, p1); if (h && (!best || h.t < best.t)) best = { t: h.t }; }
      } else {
        const tg = SS.targetSeg(p0, p1);
        if (tg && (!best || tg.f < best.t)) best = { t: tg.f, tg };
      }
      const g1 = terrainH(p1.x, p1.z);
      if (p1.y <= g1) { const g0 = terrainH(p0.x, p0.z), e0 = p0.y - g0, e1 = p1.y - g1, f = e0 > 0 ? e0 / (e0 - e1) : 0; if (!best || f < best.t) best = { t: f }; }
      if (best) hit = { pt: new V3().lerpVectors(p0, p1, best.t), u: best.u, zone: best.zone, tg: best.tg, veh: best.veh };
      else if (r.t > (r.atgm ? 20 : r.gl ? 14 : 4.5)) hit = { pt: r.p.clone(), air: true };
    }
    if (hit) {
      if (hit.tg) { const T = hit.tg.T; T.hits.push({ a: hit.tg.a, b: T.kind === 'steel' ? hit.tg.b + 0.735 : hit.tg.b, score: 10 }); if (T.kind === 'ring') SS.paintRing(T); else { SS.paintSteel(T); T.swingV += 6; } }
      if (r.smoke) { SS.spawnPuff(hit.pt, 0xcfcac0, 1.5, 3, 6, 1.2, 0.5); smokeWall(hit.pt, r.v, 3); scene.remove(r.mesh); rockets.splice(i, 1); continue; }
      if (r.gl && r.t < 0.25) { SS.spawnPuff(hit.pt, 0x8a8070, 0.3, 0.6, 2, 0.3, 0.1); scene.remove(r.mesh); rockets.splice(i, 1); continue; }   // ВОГ взводится через 10–15 м
      explode(hit.pt, r.atgm ? 2.6 : r.gl ? 0.8 : r.lite ? 1.9 : 1.6, { weap: r.atgm ? 'atgm' : r.gl ? 'grenade' : r.lite ? 'nar' : undefined, owner: r.player ? PL : r.owner, by: r.player ? 'player' : '', direct: hit.u ? { u: hit.u, zone: hit.zone } : null, veh: hit.veh, ground: !hit.air, quick: !!r.lite });
      scene.remove(r.mesh); rockets.splice(i, 1);
      continue;
    }
    r.mesh.position.copy(r.p);
    r.mesh.lookAt(_v.copy(r.p).sub(r.v));
    r.mesh.userData.fl.visible = !r.gl && r.t > 0.06 && (r.t < 0.56 || !!r.atgm);
    r.sm += dt;
    if (r.sm > (r.lite ? 0.075 : 0.03) && !r.gl) { r.sm = 0; SS.spawnPuff(r.p, r.t < 0.56 ? 0xd9d4c8 : 0xa9a49a, 0.5, 2.2, 1, 0.15, 0.03); }
  }
}
const RK_TABLE = (function () {
  const tb = [];
  for (let a = 0; a <= 0.09; a += 0.0005) {
    const p = new V3(), v = new V3(0, Math.sin(a), -Math.cos(a)).multiplyScalar(117); let t = 0, D = 0;
    for (let i = 0; i < 2000; i++) {
      const sp = v.length(), k = RK_K * sp;
      let ax = -k * v.x, ay = -k * v.y - 9.81, az = -k * v.z;
      if (t > 0.06 && t < 0.56) { ax += v.x / sp * 390; ay += v.y / sp * 390; az += v.z / sp * 390; }
      v.x += ax * 0.004; v.y += ay * 0.004; v.z += az * 0.004; p.addScaledVector(v, 0.004); t += 0.004;
      if ((p.y < 0 && t > 0.05) || t > 4.5) { D = -p.z; break; }
    }
    tb.push([a, D]);
  }
  return tb;
})();
HOOK.rocketElev = function (D) {
  for (let i = 1; i < RK_TABLE.length; i++) if (RK_TABLE[i][1] >= D) { const a = RK_TABLE[i - 1], b = RK_TABLE[i]; return lerp(a[0], b[0], (D - a[1]) / (b[1] - a[1] || 1)); }
  return RK_TABLE[RK_TABLE.length - 1][0];
};

/* ================= артиллерия и миномёты ================= */
function callArtillery(center, count, spread, team, delay, power, byPlayer, weap) {
  for (let i = 0; i < count; i++) B.shells.push({ t: delay + i * rnd(0.3, 0.7) + Math.random() * (count > 1 ? 0.5 : 0), pos: new V3(center.x + gauss() * spread, 0, center.z + gauss() * spread * 1.2), team, wh: false, power: power || 1.6, byPlayer: !!byPlayer, weap: weap || 'art' });
}
function updateShells(dt) {
  if (B.adjQ && B.t > B.adjQ.t) { const q = B.adjQ; B.adjQ = null; q.fn(); }
  for (let i = B.shells.length - 1; i >= 0; i--) {
    const s = B.shells[i]; s.t -= dt;
    if (!s.wh && s.t < 1.5) { s.wh = true; whistle(s.pos.distanceTo(PL.pos)); }
    if (s.t <= 0) { s.pos.y = terrainH(s.pos.x, s.pos.z); if (s.smoke) { makeSmoke(s.pos, rnd(15, 19), rnd(50, 62)); boom(s.pos.distanceTo(PL.pos), 0.25); } else explode(s.pos, s.power, { by: s.byPlayer ? 'player' : '', weap: s.weap, owner: s.byPlayer ? PL : null }); B.shells.splice(i, 1); }
  }
}
HOOK.callArt = function () {
  if (B.op && B.op.def.stealth) { opStone(); return; }
  if (B.match) { matchStrike(); return; }
  if (!B.active || !PL.alive) return;
  if (B.artLeft <= 0) { feed('Артиллерия: заявки исчерпаны'); return; }
  if (!LRF.pt || LRF.t <= 0) { feed('Сначала измерьте дальность лазером (бинокль)'); return; }
  const d = LRF.pt.distanceTo(PL.pos);
  if (d < 120) { feed('Слишком близко к своим — нужна цель дальше 120 м', 'bad'); return; }
  artPick(LRF.pt.clone(), d);
  updateArtBtn();
};
// вызов огня: пристрелка одним снарядом, затем фугас или дым; без пристрелки — разброс шире и смещение
function artPick(pt, d) {
  let el = $('artPick');
  if (!el) { el = document.createElement('div'); el.id = 'artPick'; document.body.appendChild(el); }
  const adj = B.artAdj && B.artAdj.pos.distanceTo(pt) < 70;
  el.innerHTML = '<div>Кв. ' + grid(pt) + ' · ' + Math.round(d) + ' м · заявок ' + B.artLeft + (adj ? ' · <b>пристреляно</b>' : '') + '</div>';
  const opts = [['range', 'ПРИСТРЕЛКА'], ['he3', 'ФУГАС ×3'], ['he6', 'ФУГАС ×6 (2 заявки)'], ['smoke', 'ДЫМ ×4'], ['x', '✕']];
  for (const [k, t] of opts) { const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = t; bt.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); el.hidden = true; if (k !== 'x') artFire(k, pt, d); }); el.appendChild(bt); }
  el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 9000);
}
function artFire(k, pt, d) {
  if (!B.active || !PL.alive) return;
  const adj = B.artAdj && B.artAdj.pos.distanceTo(pt) < 70;
  const c = pt.clone().add(adj ? new V3(gauss() * 4, 0, gauss() * 4) : new V3(gauss() * 28, 0, gauss() * 28));
  if (k === 'range') {
    if (B.t < (B.artRngT || 0)) { feed('Батарея: пристрелочный ещё в пути', 'bad'); return; }
    B.artRngT = B.t + 10; const e = new V3(gauss() * 35, 0, gauss() * 35);
    callArtillery(pt.clone().add(e), 1, 0.5, B.side, 8, 1.6, true);
    const fwd = new V3(pt.x - PL.pos.x, 0, pt.z - PL.pos.z).normalize(), lat = e.x * -fwd.z + e.z * fwd.x, lon = e.x * fwd.x + e.z * fwd.z;
    feed('Батарея: пристрелочный, подлёт 8 с', 'me');
    B.adjQ = { t: B.t + 8.6, fn: () => { if (!B.active) return; B.artAdj = { pos: pt.clone() };
      feed('Разрыв: ' + (Math.abs(lon) < 5 ? 'по дальности точно' : lon > 0 ? 'перелёт ' + Math.round(lon) + ' м' : 'недолёт ' + Math.round(-lon) + ' м') + ', ' + (Math.abs(lat) < 5 ? 'по направлению точно' : (lat > 0 ? 'правее ' : 'левее ') + Math.round(Math.abs(lat)) + ' м') + '. Поправка введена — теперь огонь на поражение', 'me'); } };
    return;
  }
  const need = k === 'he6' ? 2 : 1;
  if (B.artLeft < need) { feed('Артиллерия: заявок не хватает', 'bad'); return; }
  B.artLeft -= need; if (B.op && B.op.def.call) B.op.def.call(B.op);
  if (k === 'smoke') {
    const fwd = new V3(pt.x - PL.pos.x, 0, pt.z - PL.pos.z).normalize();
    for (let i = 0; i < 4; i++) B.shells.push({ t: 9 + i * 0.6, pos: new V3(c.x - fwd.z * (i - 1.5) * 30, 0, c.z + fwd.x * (i - 1.5) * 30), team: B.side, wh: false, power: 0.3, smoke: true, byPlayer: true });
    feed('Батарея: 4 дымовых, завеса поперёк направления на цель, подлёт 9 с', 'me');
  } else {
    const n = k === 'he6' ? 6 : 3;
    callArtillery(c, n, adj ? 9 : 22, B.side, 9, 2.3, true);
    feed('Батарея: огонь! ' + n + ' фугасных, ' + Math.round(d) + ' м' + (adj ? ' по пристрелке' : ' без пристрелки — разброс шире') + ', подлёт 9 с', 'me');
  }
  updateArtBtn();
}
function updateArtBtn() { if (B.match) return; if (B.op && B.op.def.stealth) { $('artTxt').textContent = 'КАМЕНЬ ' + B.op.stones; $('bArt').disabled = !B.op.quiet || !(B.op.stones > 0); return; } $('artTxt').textContent = 'АРТ ' + B.artLeft; $('bArt').disabled = B.artLeft <= 0; }
$('bArt').addEventListener('pointerdown', (e) => { if (document.body.classList.contains('editing')) return; e.preventDefault(); e.stopPropagation(); SS.audioInit(); HOOK.callArt(); });
// миномёты людей бьют по разведанным роботам
function friendNear(team, p, r) {
  for (const u of units) if (u.team === team && u.alive && Math.abs(u.pos.x - p.x) < r && Math.abs(u.pos.z - p.z) < r) return true;
  return PL.alive && PL.team === team && Math.abs(PL.pos.x - p.x) < r && Math.abs(PL.pos.z - p.z) < r;
}
const MORT_AMMO = 24;
function updateMortars(dt) {
  if (S.mortars === false) return;
  for (const m of mortars) {
    if (m.player || !m.team) continue;
    m.crew = m.crew.filter((c) => c.alive);
    if (!m.crew.length) continue;
    if (m.team === 'h' && B.scen === 'def' && !B.alarm) continue;
    if (B.t < (B.prepT || 0) && m.team === defTeam()) continue;
    m.cool -= dt;
    if (m.cool > 0) continue;
    if ((m.ammo = m.ammo == null ? MORT_AMMO : m.ammo) <= 0) { if (!m.dry) { m.dry = true; if (isFriend(m.team)) feed('Миномётчики: мины кончились!', 'bad'); } m.cool = 30; continue; }
    // цель — скопление врагов, которых видели в последние 8 с (не по памяти), 150–2100 м, не ближе 40 м к своим
    const K = TK[m.team];
    let best = null, bs = 0; const dsg = tgtFor(m.team, m.pos, 150, 2100); if (dsg && B.t - dsg.t < 12) best = { pos: dsg.pos, t: dsg.t, dsg: true };
    if (!best) for (const [e, k] of K) {
      if (!e.alive || B.t - k.t > 8) continue;
      const d = k.pos.distanceTo(m.pos); if (d < 150 || d > 2100) continue;
      if (friendNear(m.team, k.pos, 40)) continue;
      let sc = 1; for (const [e2, k2] of K) if (e2 !== e && e2.alive && B.t - k2.t < 15 && k2.pos.distanceTo(k.pos) < 30) sc++;
      if (inTrench(k.pos)) sc += 1;
      if (e === PL || e.isPlayer) sc -= 0.6;   // одиночку (игрока) в укрытии миномётом не гоняют — нужна группа
      sc += Math.random() * 0.5;
      if (sc > bs) { bs = sc; best = k; }
    }
    // нет свежих данных: по старой цели — не больше двух мин «по площади», дальше ждём наблюдателя
    if (!best && m.tgt && m.blind < 2 && B.t - (m.tgtT || -99) < 40) { best = { pos: m.tgt.clone(), t: m.tgtT, old: true }; }
    if (!best) { m.cool = 2; continue; }
    const rob = m.crew.some(isBot), sMin = rob ? 12 : 18;
    // поправка только если цель снова увидели после прошлого выстрела; иначе разброс растёт
    if (best.old) { m.spread = Math.min(80, m.spread * 1.3); m.blind = (m.blind || 0) + 1; }
    else if (m.tgt && m.tgt.distanceTo(best.pos) < 40 && best.t > (m.shotT || -99)) { m.spread = Math.max(sMin, m.spread * (rob ? 0.65 : 0.75)); m.blind = 0; }
    else if (!m.tgt || m.tgt.distanceTo(best.pos) >= 40) { m.spread = rob ? rnd(30, 40) : rnd(45, 60); m.blind = 0; }
    m.tgt = best.pos.clone(); if (!best.old) m.tgtT = best.t; m.shotT = B.t;
    const d = best.pos.distanceTo(m.pos);
    const tof = 7 + d / 260;
    callArtillery(best.pos, 1, m.spread, m.team, tof, rob ? 2.0 : 1.8, false, 'mortar');
    m.ammo--;
    m.cool = rob ? rnd(5.5, 7.5) : m.crew.length > 1 ? rnd(7, 9) : rnd(10, 13);
    m.shots++;
    mortarThump(m.pos.distanceTo(camera.position));
    SS.fxPuff(_v.copy(m.pos).setY(m.pos.y + 1.4), 0xcfcac0, 0.6, 3, 2, _v2.set(0, 1.2, 0), 0.6);
    m.crew.forEach((c) => { c.kick = 1; });
    if (m.shots === 1) { if (isFriend(m.team)) feed('Наши миномёты открыли огонь, ' + Math.round(d) + ' м'); else cmdSay('Противник бьёт из миномётов! Не скучиваться!'); }
  }
}

/* ================= ночь: осветительные ракеты, лазеры ================= */
const flareLight = new THREE.PointLight(0xffe8c0, 0, 900, 1.3); scene.add(flareLight);
const flareSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: SS.glowTex, color: 0xfff0d0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); flareSpr.visible = false; scene.add(flareSpr);
const FL = { on: false, pos: new V3(), t: 0 };
const isNight = () => !!(SS.WEATHER[S.weather] && SS.WEATHER[S.weather].night);
const isDark = () => !!(SS.WEATHER[S.weather] && SS.WEATHER[S.weather].dark);
function launchFlare(at, tm) {
  FL.on = true; FL.t = 0; FL.pos.set(at.x, terrainH(at.x, at.z) + 190, at.z);
  const AC = SS.getAC(); if (AC) SS.noiseHit(AC.currentTime, 0.5, 'bandpass', 1800, 0.2, 2);
  if (isFriend(tm || 'h')) feed('Осветительная ракета!');
}
function updateFlare(dt) {
  if (!FL.on) { flareLight.intensity = 0; flareSpr.visible = false; return; }
  FL.t += dt; FL.pos.y -= 3.2 * dt;
  const k = FL.t < 1 ? FL.t : FL.t > 22 ? Math.max(0, 1 - (FL.t - 22) / 3) : 1;
  flareLight.position.copy(FL.pos); flareLight.intensity = 3.2 * k * (0.9 + Math.random() * 0.2);
  flareSpr.visible = true; flareSpr.position.copy(FL.pos); flareSpr.scale.set(18 * k + 2, 18 * k + 2, 1);
  if (FL.t > 25) FL.on = false;
}
function lightAt(p) {
  if (!isNight()) return 1;
  if (FL.on && Math.hypot(p.x - FL.pos.x, p.z - FL.pos.z) < 420) return 0.95;
  return isDark() ? 0.07 : 0.18;
}
const laserMat = new THREE.LineBasicMaterial({ color: 0xff2414, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
function laserFor(u) {
  if (u.laser) return u.laser;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const l = new THREE.Line(g, laserMat); l.frustumCulled = false; scene.add(l);
  const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: SS.glowTex, color: 0xff3020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); dot.scale.set(0.5, 0.5, 1); scene.add(dot);
  u.laser = { l, dot };
  return u.laser;
}
function updateLaser(u) {
  const on = isNight() && u.alive && canShoot(u) && (u.target || u.engaged) && !u.mortar;
  const L = u.laser;
  if (!on) { if (L) { L.l.visible = false; L.dot.visible = false; } return; }
  const lz = laserFor(u);
  const g = u.rig.gun;
  const o = g.localToWorld(_v.set(0.06, 0.04, -0.6));
  const tip = g.localToWorld(_v2.set(0.06, 0.04, -2));
  const dir = tip.sub(o).normalize();
  const d = u.target ? Math.min(700, o.distanceTo(u.target.isPlayer ? PL.pos : u.target.pos) + 2) : 180;
  const end = _v3.copy(o).addScaledVector(dir, d);
  const st = staticHit(o, end); if (st != null) end.lerpVectors(o, end, st);
  const a = lz.l.geometry.attributes.position.array;
  a[0] = o.x; a[1] = o.y; a[2] = o.z; a[3] = end.x; a[4] = end.y; a[5] = end.z;
  lz.l.geometry.attributes.position.needsUpdate = true;
  lz.l.visible = true; lz.dot.visible = isNight() || HOOK.vision === 'nvg'; lz.dot.position.copy(end);
}

/* ================= сетка для попаданий ================= */
const GRID = new Map(), GC = 8, _cand = [], _sep = [], _sep2 = [], _lodD = [];
function gridBuild() {
  GRID.clear();
  for (const u of units) { if (!u.alive && !(u.down && !u.dead && !u.evac)) continue; const k = Math.floor(u.pos.x / GC) * 100003 + Math.floor(u.pos.z / GC); let a = GRID.get(k); if (!a) GRID.set(k, a = []); a.push(u); }
}
function gridQuery(p0, p1, pad, out) {
  out.length = 0;
  const x0 = Math.floor((Math.min(p0.x, p1.x) - pad) / GC), x1 = Math.floor((Math.max(p0.x, p1.x) + pad) / GC);
  const z0 = Math.floor((Math.min(p0.z, p1.z) - pad) / GC), z1 = Math.floor((Math.max(p0.z, p1.z) + pad) / GC);
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const a = GRID.get(i * 100003 + j); if (a) for (const u of a) out.push(u); }
  return out;
}
const attTeam = () => (B.scen === 'att' ? 'h' : 'r');
const WALL = () => B.scen === 'ops' || B.scen === 'wall' || B.scen === 'points' || B.scen === 'match';
const POINTS = () => B.scen === 'points' || (B.scen === 'match' && !!B.match && (B.match.mode === 'dom' || B.match.mode === 'adv'));
const ADVM = () => !!(B.match && B.match.mode === 'adv');
const WMAPS = {
  field:    { name: 'Поле за рекой', h: [0, -880], r: [0, -1460] },
  crossing: { name: 'Переправа', h: [0, -640], r: [0, -1080], hold: 'h' },
  kurgans:  { name: 'Курганы', h: [470, -960], r: [520, -1390] },
  forest:   { name: 'Лесополоса', h: [-250, -1290], r: [-260, -1760] },
  points:   { name: 'Поле точек', h: [0, -860], r: [0, -1480], hidden: true },
};
HOOK.wmaps = WMAPS;
const defTeam = () => (B.scen === 'att' ? 'r' : 'h');

/* ================= командир: квадраты, приказы ================= */
const GCOL = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ';
function grid(p) { const c = clamp(Math.floor((p.x + 1000) / 100), 0, GCOL.length - 1), r = Math.floor((-p.z + 600) / 100) + 1; return GCOL[c] + '-' + r; }
// реплики бойцов рядом (js/voice.js); громкость и отключение — «Голоса и рация» в настройках
const VO = () => SS.VOICE;
const vSay = (text, u) => { const V = VO(); if (!V || (u && isBot(u))) return;
  if (/Санитар|зацепило|Ранен!/.test(text)) V.shout('hurt', u, { cd: 9 }); else if (/^Граната/.test(text)) V.shout('gren', u, { cd: 8 });
  else if (/^Готов|один!/.test(text)) V.shout('kill', V.near(45), { cd: 10, delay: 0.45 }); };
function cmdSay(text) {
  vSay(text.replace(/кв\. ([А-Я])-(\d+)/g, 'квадрат $1 $2').replace(/\(.*?\)/g, ''), null, { force: true, rate: 1.22 });
  feed((B.side === 'r' ? 'Штаб: ' : 'Командир: ') + text, 'cmd');
  const AC = SS.getAC(); if (AC) { SS.tone(AC.currentTime, 1400, 0.06, 0.05, 'square'); SS.tone(AC.currentTime + 0.08, 1800, 0.06, 0.05, 'square'); SS.noiseHit(AC.currentTime + 0.15, 0.35, 'bandpass', 2500, 0.05, 1); }
}
function siren() {
  const AC = SS.getAC(); if (!AC) return;
  for (let k = 0; k < 6; k++) SS.tone(AC.currentTime + k * 0.62, k % 2 ? 1150 : 620, 0.6, 0.11, 'sawtooth', k % 2 ? 620 : 1150);
}
function raiseAlarm(why) {
  if (B.alarm || !B.active || B.scen !== 'def') return;
  B.alarm = true;
  if (isFriend('h')) { siren(); vSay('Тревога! К бою!', null, { force: true, rate: 1.3 }); cmdSay('ТРЕВОГА! ' + (why ? why + '. ' : '') + 'Все по местам, рассредоточиться!'); }
  for (const u of units) if (u.team === 'h' && u.alive && u.state === 'camp') { sendTo(u, u.home, rnd(0.2, 3.5)); u.run = true; }
  if (B.side === 'h' && PL.alive && B.pslot && PL.pos.distanceTo(B.pslot.pos) > 8) B.obj2 = { pos: B.pslot.pos.clone(), text: B.pslot.text + ', кв. ' + grid(B.pslot.pos) };
}
function commander() {
  const me = B.side, foe = enemyTeam(me);
  const known = TK[me];
  for (const g of squads) {
    if (g.team !== foe || B.announced.has(g)) continue;
    const seen = g.members.find((m) => m.alive && known.has(m) && B.t - known.get(m).t < 5);
    if (!seen) continue;
    B.announced.add(g);
    const p = seen.pos, d = Math.round(p.distanceTo(PL.pos));
    let txt = (B.pvp ? 'Группа противника' : foe === 'r' ? 'Группа роботов' : 'Группа людей') + ', кв. ' + grid(p) + ', дальность ' + d + ', направление — ' + dirWord(p) + '.';
    if (B.scen === 'def' && foe === 'r') {
      if (p.x > 160) txt += ' Обходят справа по балке — «Корд-2», перенести огонь!';
      else if (p.x < -160) txt += ' Обходят слева через лес — пулемётам левого фланга внимание!';
      else txt += ' Миномётам — огонь по квадрату!';
      if (Math.abs(p.x) > 160 && d < 900 && PL.squad && PL.alive && !PL.robot) { const side = p.x > 0 ? 1 : -1; const s = slots.front.filter((q) => !q.used && Math.sign(q.pos.x) === side && Math.abs(q.pos.x) > 60).sort((a, b) => Math.abs(a.pos.x) - Math.abs(b.pos.x))[0]; if (s) { B.obj2 = { flank: true, pos: s.pos.clone(), text: 'Тройке: выдвинуться на ' + (side > 0 ? 'правый' : 'левый') + ' фланг, кв. ' + grid(s.pos) + ', прикрыть' }; txt += ' Тройка — на ' + (side > 0 ? 'правый' : 'левый') + ' фланг!'; } }
    }
    cmdSay(txt);
    return;
  }
  if (smokes.length > B.smokeSaid) { B.smokeSaid = smokes.length; const s = smokes[smokes.length - 1]; if (s.pos.distanceTo(PL.pos) < 1500) cmdSay('Дым в квадрате ' + grid(s.pos) + ' — противник готовит рывок, наблюдать!'); }
  const assaulting = squads.find((g) => g.team === foe && g.phase === 'assault' && g.members.some((m) => m.alive));
  if (assaulting && !B.assaultSaid) { B.assaultSaid = true; cmdSay(foe === 'r' && !B.pvp ? 'Роботы идут на штурм! Гранаты к бою, бить в упор!' : 'Противник идёт на штурм высоты! Гранаты к бою, всем — огонь!'); }
  B.sitT -= 1.5;
  if (B.sitT <= 0) {
    B.sitT = rnd(55, 75);
    const mine = units.filter((u) => u.team === me && u.alive).length + (PL.alive ? 1 : 0);
    const wnd = units.filter((u) => u.team === me && u.alive && u.hp < 60).length;
    const ks = [...known.keys()].filter((e) => e.alive).length;
    cmdSay('Доклад: в строю ' + mine + (me === 'h' ? ', раненых ' + wnd : '') + '. Противника замечено: ' + ks + '.');
  }
  if (B.obj2 && PL.alive && PL.pos.distanceTo(B.obj2.pos) < 10) { feed('Выполнено: ' + B.obj2.text, 'me'); if (PL.squad && B.obj2.flank) squadCmd('follow'); B.obj2 = null; }
}

/* ================= гранаты ================= */
const grenades = [];
const grenGeo = new THREE.SphereGeometry(0.05, 8, 6), grenMat = new THREE.MeshLambertMaterial({ color: 0x3d4a2c });
function throwGrenade(from, vel, team, byPlayer, owner) {
  const m = new THREE.Mesh(grenGeo, grenMat); m.position.copy(from); scene.add(m);
  grenades.push({ p: from.clone(), v: vel.clone(), t: 0, fuse: rnd(3.0, 3.8), team, byPlayer, owner, mesh: m });
  if (VO()) { if (byPlayer) VO().shout('mygren', null, { cd: 12 }); else if (owner && !isBot(owner)) VO().shout('gren', isFriend(team) ? owner : VO().near(22), { cd: 8, r: 30 }); }
}
function lobVel(from, to, t) { return new V3((to.x - from.x) / t, (to.y - from.y + 0.5 * 9.8 * t * t) / t, (to.z - from.z) / t); }
function updateGrenades(dt) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i]; g.t += dt;
    const p0 = g.p.clone();
    g.v.y -= 9.8 * dt; g.p.addScaledVector(g.v, dt);
    const st = B.active ? staticHit(p0, g.p) : null;
    if (st != null) { g.p.lerpVectors(p0, g.p, st); g.v.multiplyScalar(-0.3); }
    const gy = terrainH(g.p.x, g.p.z) + 0.05;
    if (g.p.y < gy) { g.p.y = gy; g.v.y = Math.abs(g.v.y) * 0.3; g.v.x *= 0.5; g.v.z *= 0.5; }
    g.mesh.position.copy(g.p); g.mesh.rotation.x += dt * 8;
    if (g.t > g.fuse) { explode(g.p.clone(), 0.7, { by: g.byPlayer ? 'player' : '', weap: 'grenade', owner: g.byPlayer ? PL : g.owner }); scene.remove(g.mesh); grenades.splice(i, 1); }
  }
}
function updateGrenBtn() { const b = $('bGren'); if (b) { $('grenTxt').textContent = 'ГРАНАТА ' + (PL.gren || 0); b.disabled = !(PL.gren > 0); } }
HOOK.grenReady = () => PL.alive && !PL.downed && PL.gren > 0 && !HOOK.dead && !PL.robot;
HOOK.grenade = function () {
  if (!PL.alive || !(PL.gren > 0) || HOOK.dead) return;
  const dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  const from = camera.position.clone().addScaledVector(dir, 0.6);
  throwGrenade(from, dir.multiplyScalar(PL.robot ? 19 : 15).add(_v.set(0, 3.5, 0)).add(PL.vel), PL.team, true, null);
  PL.gren--; updateGrenBtn();
  const AC = SS.getAC(); if (AC) SS.noiseHit(AC.currentTime, 0.12, 'bandpass', 900, 0.2, 1.5);
};

/* ================= десант ================= */
const chuteGeo = (function () { const g = new THREE.SphereGeometry(3.6, 10, 6, 0, TAU, 0, Math.PI / 2.3); g.scale(1, 0.55, 1); return g; })();
const chuteMat = new THREE.MeshLambertMaterial({ color: 0x5a6640, side: THREE.DoubleSide });
function addChute(u) { u.chute = { mesh: new THREE.Mesh(chuteGeo, chuteMat), ph: Math.random() * TAU }; scene.add(u.chute.mesh); }
function updateChutes(dt) {
  for (const u of units) {
    if (!u.chute) continue;
    const ch = u.chute;
    if (!u.alive) { scene.remove(ch.mesh); u.chute = null; continue; }
    const w = SS.windAt(u.pos.z, SS.getSimT());
    u.pos.x += w[0] * 0.3 * dt; u.pos.z += w[1] * 0.3 * dt; u.pos.y -= 5.5 * dt;
    ch.ph += dt;
    ch.mesh.position.set(u.pos.x + Math.sin(ch.ph) * 0.3, u.pos.y + 5.4, u.pos.z); ch.mesh.rotation.z = Math.sin(ch.ph * 0.8) * 0.08;
    const gy = terrainH(u.pos.x, u.pos.z);
    if (u.pos.y <= gy) { u.pos.y = gy; scene.remove(ch.mesh); u.chute = null; u.state = 'pos'; u.crouchT = 1; SS.spawnPuff(u.pos, 0x8a7a5c, 0.8, 1.2, 2, 0.3, 0.3); }
  }
  if (B.pchute) {
    B.pchute.position.set(camera.position.x, camera.position.y + 5.2, camera.position.z);
    if (P.jy <= 0.01) { scene.remove(B.pchute); B.pchute = null; HOOK.chute = false; feed('Приземлились! К бою!', 'me'); }
  }
}

/* ================= атмосфера ================= */
function atmosphere(dt) {
  const night = isNight();
  B.horizT -= dt;
  if (B.horizT <= 0) {
    B.horizT = rnd(night ? 9 : 16, night ? 18 : 30);
    const a = rnd(-1.2, 1.2) + (Math.random() < 0.5 ? 0 : Math.PI), r = rnd(3200, 5200);
    const p = _v.set(Math.sin(a) * r, 40 + Math.random() * 60, HILL.cz - Math.cos(a) * r);
    SS.fxGlow(p, Math.random() < 0.5 ? 0xffb060 : 0xfff0d0, 120, 380, rnd(0.3, 0.7), null, night ? 0.8 : 0.25, 0, 0, 0);
    const AC = SS.getAC(); if (AC) SS.noiseHit(AC.currentTime + r / 343 * 0.3, 2.2, 'lowpass', 110, 0.12);
  }
  if (night && B.scen === 'def' && !B.alarm) {
    B.cricketT -= dt;
    if (B.cricketT <= 0) { B.cricketT = rnd(0.6, 2.2); const AC = SS.getAC(); if (AC) for (let k = 0; k < 3; k++) SS.tone(AC.currentTime + k * 0.07, rnd(4200, 4800), 0.035, 0.012, 'sine'); }
  }
  if (B.scen === 'def' && CAMPFIRE) {
    B.fireT -= dt;
    if (B.fireT <= 0) { B.fireT = 0.09; SS.fxGlow(_v.set(CAMPFIRE.x + gauss() * 0.2, CAMPFIRE.y + 0.3, CAMPFIRE.z + gauss() * 0.2), 0xff8a30, 0.5, 0.15, 0.6, _v2.set(0, 1.2, 0), night ? 0.9 : 0.5, 0, 0, 0); if (Math.random() < 0.2) SS.fxPuff(_v.set(CAMPFIRE.x, CAMPFIRE.y + 1, CAMPFIRE.z), 0x6a6660, 0.6, 2.2, 4, _v2.set(0, 0.8, 0), 0.4); }
  }
}

/* ================= мини-карта ================= */
const MM = $('minimap'), mmc = MM ? MM.getContext('2d', { willReadFrequently: true }) : null;
let mmBig = false;
// большая карта в «Наступлении»: тап по своей машине — выбрать, тап по карте — машина едет туда (тап по базе — домой)
function mmWorld(e) {
  const r = MM.getBoundingClientRect(), W = MM.width, H = MM.height, cx = (e.clientX - r.left) * W / r.width, cy = (e.clientY - r.top) * H / r.height;
  const R = B.match.A.rect, sx = R[2] - R[0], sz = R[3] - R[1], k = Math.min(W / sx, H / sz) * 0.96, ox = W / 2 - (R[0] + sx / 2) * k, oz = H / 2 - (R[1] + sz / 2) * k;
  return { x: (cx - ox) / k, z: (cy - oz) / k, k };
}
function vehOrder(v, x, z) {
  const base = baseV(v.team);
  if (Math.hypot(x - base.x, z - base.z) < 60) { v.cmd = null; v.mode = 'rtb'; v.ai.t = 0; for (const g of squads) if (g.mveh === v && g.ms !== 'load') g.ms = 'rtb'; feed('Вы: ' + v.K.name + ' — на базу! · Экипаж: принял', 'me'); return; }
  const p = clampArena(new V3(x, 0, z), 8); p.y = terrainH(p.x, p.z);
  v.cmd = { pos: p, t: B.t + 240 }; v.ai.t = 0; v.ai.arr = false; if (v.mode === 'wait' || v.mode === 'rtb') v.mode = 'support';
  for (const g of squads) if (g.mveh === v && (g.ms === 'load' || g.ms === 'rtb')) { g.ms = 'ride'; g.rideT = B.t; v.mode = 'ride'; }
  B.mark = { pos: p.clone(), name: v.K.name + ' → кв. ' + grid(p), t: B.t + 25 };
  feed('Вы: ' + v.K.name + ' — выдвигайся в кв. ' + grid(p) + ', ' + Math.round(Math.hypot(p.x - v.pos.x, p.z - v.pos.z)) + ' м · Экипаж: принял', 'me');
}
if (MM) MM.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  if (mmBig && ADVM() && B.active && B.match) {
    const w = mmWorld(e), own = VEH.filter((v) => v.alive && !v.K.air && v.team === B.side && v.crew.drive && v.crew.drive !== PL && v.crew.drive.alive);
    const hit = own.map((v) => [v, Math.hypot(v.pos.x - w.x, v.pos.z - w.z) * w.k]).filter((q) => q[1] < 16).sort((a, b) => a[1] - b[1])[0];
    if (hit) { B.mmSel = hit[0]; feed('Выбран ' + hit[0].K.name + ': укажите точку на карте (база — вернуть)', 'me'); return; }
    if (B.mmSel && B.mmSel.alive && VEH.includes(B.mmSel)) { vehOrder(B.mmSel, w.x, w.z); B.mmSel = null; mmBig = false; MM.classList.remove('big'); return; }
    B.mmSel = null;
  }
  mmBig = !mmBig; MM.classList.toggle('big', mmBig);
  if (mmBig && ADVM() && VEH.some((v) => v.alive && v.team === B.side && v.crew.drive && v.crew.drive !== PL)) feed('Карта: тап по своей машине — выбрать, затем тап по точке — приказ', 'me');
});
// скрытное задание: рядом с противником карта сама приближается, чтобы были видны секторы обзора часовых
let mmN = false;
function mmNear() { const O = B.op; if (!O || !O.quiet || !O.def.stealth) return mmN = false; let d = 1e9; for (const u of units) if (u.team !== B.side && u.alive) d = Math.min(d, u.pos.distanceTo(PL.pos)); return mmN = d < (mmN ? 230 : 190); }
function drawMinimap() {
  if (!mmc) return;
  const W = MM.width, H = MM.height, c = mmc;
  if (ADVM() && mmBig) { drawSector(c, W, H, null); c.fillStyle = 'rgba(236,240,220,.85)'; c.font = '600 13px monospace'; c.textAlign = 'left'; c.fillText('кв. ' + grid(PL.pos), 6, H - 8); return; }
  c.clearRect(0, 0, W, H);
  c.fillStyle = 'rgba(18,24,14,.78)'; c.fillRect(0, 0, W, H);
  const MA = B.match ? B.match.A.rect : null, ADV = ADVM(), MC = MA && !ADV;
  const R = ADV ? 280 : MC ? Math.max(MA[2] - MA[0], MA[3] - MA[1]) * (mmBig ? 0.56 : 0.53) : mmBig ? 1350 : mmNear() ? 190 : 600, cx = MC ? (MA[0] + MA[2]) / 2 : mmBig && !ADV ? 0 : PL.pos.x, cz = MC ? (MA[1] + MA[3]) / 2 : mmBig && !ADV ? -760 : PL.pos.z, k = W / (2 * R);
  const X = (x) => W / 2 + (x - cx) * k, Y = (z) => H / 2 + (z - cz) * k;
  const step = MC ? 25 : mmBig ? 200 : 100;
  c.strokeStyle = 'rgba(220,230,200,.08)'; c.lineWidth = 1;
  for (let x = Math.ceil((cx - R) / step) * step; x < cx + R; x += step) { c.beginPath(); c.moveTo(X(x), 0); c.lineTo(X(x), H); c.stroke(); }
  for (let z = Math.ceil((cz - R) / step) * step; z < cz + R; z += step) { c.beginPath(); c.moveTo(0, Y(z)); c.lineTo(W, Y(z)); c.stroke(); }
  c.fillStyle = 'rgba(40,70,30,.6)';
  for (const f of FOREST) { if (Math.abs(f.x - cx) > R + f.r || Math.abs(f.z - cz) > R + f.r) continue; c.beginPath(); c.arc(X(f.x), Y(f.z), Math.max(1.5, f.r * k), 0, TAU); c.fill(); }
  c.strokeStyle = 'rgba(90,140,170,.9)'; c.lineWidth = Math.max(2, 22 * k); c.beginPath();
  for (let x = -1000; x <= 1000; x += 25) { const z = SS.riverZ(x); if (x === -1000) c.moveTo(X(x), Y(z)); else c.lineTo(X(x), Y(z)); } c.stroke();
  c.strokeStyle = 'rgba(200,180,120,.35)'; c.lineWidth = 1; c.beginPath(); c.arc(X(0), Y(HILL.cz), 330 * k, 0, TAU); c.stroke();
  c.beginPath(); c.arc(X(0), Y(HILL.cz), 120 * k, 0, TAU); c.stroke();
  c.fillStyle = 'rgba(150,120,80,.9)'; for (const pp of parapets) c.fillRect(X(pp.c.x) - 1, Y(pp.c.z) - 1, 2, 2);
  c.fillStyle = '#e8c25a'; for (const cr of crates) c.fillRect(X(cr.pos.x) - 2.5, Y(cr.pos.z) - 2.5, 5, 5);
  c.fillStyle = 'rgba(160,160,150,.5)'; for (const cv of covers) c.fillRect(X(cv.c.x) - 1, Y(cv.c.z) - 1, 2, 2);
  if (MA) { c.strokeStyle = 'rgba(255,90,60,.85)'; c.lineWidth = 2; c.strokeRect(X(MA[0]), Y(MA[1]), (MA[2] - MA[0]) * k, (MA[3] - MA[1]) * k); c.fillStyle = 'rgba(240,230,200,.18)'; for (const cv of covers) if (cv.struct && Math.abs(cv.c.x - cx) < R && Math.abs(cv.c.z - cz) < R) { c.save(); c.translate(X(cv.c.x), Y(cv.c.z)); c.rotate(Math.atan2(cv.u.z, cv.u.x)); c.fillRect(-cv.mx[0] * k, -Math.max(0.6, cv.mx[2]) * k, cv.mx[0] * 2 * k, Math.max(1.2, cv.mx[2] * 2) * k); c.restore(); } }
  c.fillStyle = 'rgba(190,190,180,.35)'; for (const s of smokes) { c.beginPath(); c.arc(X(s.pos.x), Y(s.pos.z), Math.max(3, s.r * k), 0, TAU); c.fill(); }
  const me = B.side;
  for (const u of units) {
    const x = X(u.pos.x), y = Y(u.pos.z); if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
    if (u.team === me) { if (!u.alive) { if (u.down) { c.fillStyle = 'rgba(255,90,70,.8)'; c.fillRect(x - 1.5, y - 1.5, 3, 3); } continue; } c.fillStyle = PL.squad && u.squad === PL.squad ? '#7ff0ff' : '#6fa8ff'; c.beginPath(); c.arc(x, y, 2.6, 0, TAU); c.fill(); }
  }
  for (const [e, q] of TK[me]) { if (!e.alive || e.isPlayer) continue; const age = B.t - q.t; if (age > 25) continue; c.fillStyle = 'rgba(255,70,50,' + (1 - age / 30).toFixed(2) + ')'; const x = X(q.pos.x), y = Y(q.pos.z); c.fillRect(x - 2.5, y - 2.5, 5, 5); }
  if (ADV) { const col = (t) => (t === B.side ? '#5aa2ff' : '#ff5a46'); for (const t of ['h', 'r']) { const b = B.wm[t], x = X(b[0]), y = Y(b[1]); c.fillStyle = col(t); c.fillRect(x - 6, y - 6, 12, 12); } for (const p of B.pts) { const x = X(p.pos.x), y = Y(p.pos.z); c.strokeStyle = p.own ? col(p.own) : '#bdbdbd'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, ADV_AR * k, 0, TAU); c.stroke(); } if (B.match.rally) { const x = X(B.match.rally.pos.x), y = Y(B.match.rally.pos.z); c.fillStyle = '#7ff0ff'; c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 6, y + 5); c.lineTo(x - 6, y + 5); c.closePath(); c.fill(); } }
  if (B.pts) for (const p of B.pts) { const x = X(p.pos.x), y = Y(p.pos.z); c.fillStyle = p.own ? (p.own === B.side ? '#5aa2ff' : '#ff5a46') : '#bdbdbd'; c.beginPath(); c.arc(x, y, 8, 0, TAU); c.fill(); if (p.contested) { c.strokeStyle = '#ffd34d'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.stroke(); } c.fillStyle = '#111'; c.font = '700 11px sans-serif'; c.textAlign = 'center'; c.fillText(p.n, x, y + 4); }
  if (!WALL()) { c.font = '700 10px sans-serif'; c.textAlign = 'center';
    for (const cc of CCP) { const x = X(cc.pos.x), y = Y(cc.pos.z); c.fillStyle = '#fff'; c.fillRect(x - 5, y - 5, 10, 10); c.fillStyle = '#d33'; c.fillRect(x - 4, y - 1.2, 8, 2.4); c.fillRect(x - 1.2, y - 4, 2.4, 8); }
    for (const k of ['mill', 'belt', 'vil']) { const p = POI[k]; if (!p || !p.spots.length) continue; const s0 = p.spots[0].pos; c.fillStyle = 'rgba(240,220,150,.9)'; c.fillText(k === 'mill' ? 'М' : k === 'belt' ? 'П' : 'Д', X(s0.x), Y(s0.z) + 4); } }
  if (B.op) opMap(c, X, Y);
  vehMM(c, X, Y);
  if (B.mark) { const x = X(B.mark.pos.x), y = Y(B.mark.pos.z); c.strokeStyle = '#5dff7a'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 6, 0, TAU); c.stroke(); }
  if (B.obj2) { const x = X(B.obj2.pos.x), y = Y(B.obj2.pos.z); c.strokeStyle = '#f2c94c'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 6, y); c.lineTo(x, y + 6); c.lineTo(x - 6, y); c.closePath(); c.stroke(); }
  if (B.lastMortar) { const x = X(B.lastMortar.pos.x), y = Y(B.lastMortar.pos.z); c.strokeStyle = 'rgba(255,200,80,.9)'; c.beginPath(); c.arc(x, y, 5, 0, TAU); c.stroke(); }
  c.save(); c.translate(X(PL.pos.x), Y(PL.pos.z)); c.rotate(-P.yaw); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2); c.lineTo(-5, 5); c.closePath(); c.fill(); c.restore();
  c.fillStyle = 'rgba(236,240,220,.85)'; c.font = '600 ' + (mmBig ? 13 : 15) + 'px monospace'; c.textAlign = 'left';
  c.fillText('кв. ' + grid(PL.pos), 6, H - 8);
  c.textAlign = 'right'; c.fillText(isNight() ? (isDark() ? 'ТЬМА' : 'НОЧЬ') : 'С ↑', W - 6, 16);
}

/* ================= роли и задачи ================= */
const ROLES_H = {
  rifle:  { w: ['ak', 'gp25', 'rpg', 'pya'], gren: 3, kits: 1, rockets: 2, text: 'Стрелок: АК-74М с подствольником ГП-25 (8 ВОГ, прицел сам берёт дальность по точке взгляда), РПГ с 2 гранатами, пистолет «Грач», 3 ручные гранаты.', obj: 'Уничтожить 2 робота', need: 2, val: () => B.kills },
  mg:     { w: ['pkm', 'rpk', 'pya'], gren: 1, kits: 1, text: 'Пулемётчик: ПКМ и РПК-16. Прижимать противника, прикрывать перебежки.', obj: 'Уничтожить 2 робота', need: 2, val: () => B.kills },
  sniper: { w: ['svd', 'vss', 'ksvk', 'pya'], gren: 0, kits: 1, text: 'Снайпер: СВД, бесшумный «Винторез», КСВК 12,7. Ночью — тепловизор.', obj: 'Уничтожить 2 разведчика, ракетчика или миномётчика', need: 2, val: () => (B.kc.scout || 0) + (B.kc.rocket || 0) + (B.kc.mortar || 0) },
  rpg:    { w: ['rpg', 'rpgs', 'ak', 'pya'], gren: 1, kits: 1, rockets: 6, text: 'Гранатомётчик: РПГ-7 (6 гранат) и АК.', obj: 'Уничтожить 2 тяжёлых или ракетных робота', need: 2, val: () => (B.kc.heavy || 0) + (B.kc.rocket || 0) },
  medic:  { w: ['ak', 'saiga', 'pya'], gren: 1, kits: 5, text: 'Санитар: 5 аптечек, «Сайга-12» для ближнего боя. Кнопка «АПТЕЧКА» рядом с раненым перевязывает его (+25).', obj: 'Перевязать 4 раненых', need: 4, val: () => B.healed },
  mortar: { w: ['ak', 'pya'], gren: 1, kits: 1, text: 'Миномётчик: свой 82-мм миномёт на позиции (кнопка «К МИНОМЁТУ»). Бинокль → лазер → «СБР» берёт дальность и азимут, ▲▼ ±25 м.', obj: 'Уничтожить миномётом 3 робота', need: 3, val: () => B.kw.mortar || 0 },
  captain: { w: ['ak', 'gp25', 'rpg', 'pya'], gren: 2, kits: 2, rockets: 2, art: 5, text: 'Капитан взвода: командует всеми отделениями («ЕЩЁ» → команды: взвод вперёд, держать рубеж, отход), 5 заявок на артиллерию, своя тройка.', obj: 'Победить, сохранив больше половины взвода', need: 1, val: () => (B.capOK ? 1 : 0) },
  driver: { w: ['ak', 'saiga', 'pya'], gren: 1, kits: 1, text: 'Мехвод: начинаете бой за рулём БТР-80 (наводчик — свой). АК, ремкомплект: «ЕЩЁ» → «РЕМОНТ» у повреждённой машины. Возите десант, прикрывайте бронёй.', obj: 'Проехать на технике 1 км', need: 1, val: () => ((B.drvM || 0) >= 1000 ? 1 : 0) },
  ags:    { w: ['ags17', 'ak', 'pya'], gren: 1, kits: 1, text: 'Расчёт АГС-17: станковый гранатомёт, 29 ВОГ-17 в ленте + 2 коробки, навесом до 1500 м. Стреляет лёжа или с колена; дальность берёт по точке взгляда.', obj: 'Вывести из строя 3 противников', need: 3, val: () => B.kills },
  ptrk:   { w: ['ptrk', 'ak', 'pya'], gren: 1, kits: 1, text: 'Расчёт ПТРК «Метис-М»: 4 управляемые ракеты (до 2 км). После пуска держите прицел на цели — ракета летит по проводам туда, куда вы смотрите.', obj: 'Поразить технику или огневую точку (1)', need: 1, val: () => B.kills },
  lead:   { w: ['ak', 'gp25', 'rpg', 'pya'], gren: 2, kits: 1, rockets: 3, art: 4, text: 'Командир тройки: АК, РПГ, 4 заявки на артиллерию, команды тройке.', obj: 'Уничтожить 5 роботов силами тройки', need: 5, val: () => B.kills + B.trioKills },
};
const ROLES_R = {
  assault: { w: ['rr'], gren: 2, text: 'Штурмовик: винтовка Р-12, 2 гранаты, быстрый бег.', obj: 'Ворваться в первую траншею', need: 1, val: () => (B.reachedTrench ? 1 : 0) },
  heavy:   { w: ['rmg', 'rr'], gren: 0, text: 'Тяжёлый: пулемёт П-30 на 150 патронов.', obj: 'Вывести из строя 4 человек', need: 4, val: () => B.kills },
  rocket:  { w: ['rrk', 'rr'], gren: 1, text: 'Ракетчик: РК-4 (4 ракеты в пакете) и винтовка.', obj: 'Уничтожить расчёты «Корда» или миномётов (2)', need: 2, val: () => (B.kc.hmg || 0) + (B.kc.mortar || 0) },
  scout:   { w: ['rsn', 'rr'], gren: 0, text: 'Разведчик: снайперская Р-50 «Жало» с цифровым прицелом.', obj: 'Вывести из строя 3 человек', need: 3, val: () => B.kills },
};
HOOK.roleInfo = function (side, role) { const pv = S.foe === 'man', R = (side === 'r' && !pv ? ROLES_R : ROLES_H)[role]; const t = R ? R.text + ' Задача: ' + R.obj + '.' : ''; return pv ? t.replace(/роботов|робота|робот/g, 'противников') : t; };
function roleOf() {
  if (B.op) return B.op.R;
  if (!B.pvp) return (B.side === 'r' ? ROLES_R : ROLES_H)[S.role] || (B.side === 'r' ? ROLES_R.assault : ROLES_H.rifle);
  const R = ROLES_H[S.role] || ROLES_H.rifle;
  if (S.role === 'medic' || S.role === 'mortar') return Object.assign({}, R, { obj: R.obj.replace(/роботов|робота|робот/g, 'противников') });
  return Object.assign({}, R, { obj: 'Вывести из строя ' + R.need + ' противников', val: () => B.kills });
}

/* ================= миномёт игрока ================= */
function nearCrate() { if (!B.active || !PL.alive) return null; for (const c of crates) if (Math.hypot(c.pos.x - P.x, c.pos.z - P.z) < 3) return c; return null; }
const magDefault = (r) => (r.agl ? 2 : r.mounted || r.org === 'BOT' ? null : r.type === 'auto' ? (r.mag >= 90 ? 4 : 8) : r.type === 'sniper' ? 7 : null);
function resupply() { PL.bags = bagsMax();
  const R = roleOf();
  RIFLES.forEach((r) => { const t = TUR[r.id]; if (t.mags != null) t.mags = magDefault(r); if (r.type === 'rocket' && r.org !== 'BOT') t.reserve = r.atgm ? 3 : r.gl ? 8 : R.rockets != null ? R.rockets : 2; });
  PL.gren = Math.max(PL.gren || 0, R.gren || 0); PL.kit = Math.max(PL.kit, R.kits || 1);
  updateGrenBtn(); updateMedBtn(); $('bGren').hidden = !(PL.gren > 0); SS.updateWeaponUI();
  const dr = DRN.fpvN < FPV_N || DRN.fpvH < FPV_N || DRN.batt < 150; DRN.fpvN = Math.max(DRN.fpvN, FPV_N); DRN.fpvH = Math.max(DRN.fpvH, FPV_N); fpvBtns(); DRN.batt = 150;
  feed('Боеприпасы, гранаты и аптечки пополнены' + (dr ? '; FPV — по ' + FPV_N + ' каждого вида, батарея дрона заряжена' : ''), 'me');
}
HOOK.weapons = () => (B.active ? B.loadout.slice() : null);
HOOK.canSwitch = () => !(B.active && (B.mounted || B.mortarMode || B.veh));
HOOK.toast = (t) => feed(t);
HOOK.noAmmo = () => { let c = null, d = 1e9; for (const q of crates) { const dd = q.pos.distanceTo(PL.pos); if (dd < d) { d = dd; c = q; } } feed('Нет магазинов. Подберите оружие у павших или ящик: ' + (c ? Math.round(d) + ' м, ' + dirWord(c.pos) : 'нет рядом'), 'bad'); };
function nearMortar() { if (!B.active || !PL.alive || B.match) return null; for (const m of mortars) if (Math.hypot(m.pos.x - P.x, m.pos.z - P.z) < 3.2 && !m.crew.some((c) => c.alive && c.team !== PL.team)) return m; return null; }
function mountMortar(m) {
  B.mortarMode = m; m.player = true; B.prevW = S.rifle;
  if (!m.range) m.range = 800;
  SS.selectRifle(WIDX('m82'));
  P.x = m.pos.x; P.z = m.pos.z + 1.2; P.stance = 0;
  if (LRF.pt && LRF.t > 0) HOOK.mortarAdj(0);
  feed('Вы у миномёта. ▲▼ — дальность, «СБР» — по дальномеру, огонь — выстрел', 'me');
  SS.updateTurUI();
}
function dismountMortar() { const m = B.mortarMode; if (!m) return; m.player = false; B.mortarMode = null; SS.selectRifle(B.prevW != null && RIFLES[B.prevW].type !== 'mortar' ? B.prevW : WIDX('ak')); }
HOOK.mortarAdj = function (d) {
  const m = B.mortarMode; if (!m) return;
  if (d === 0) {
    if (LRF.pt && LRF.t > 0) { m.range = clamp(Math.round(LRF.pt.distanceTo(m.pos) / 5) * 5, 100, 2400); P.yaw = faceYaw(LRF.pt.x - m.pos.x, LRF.pt.z - m.pos.z); feed('Данные с дальномера: ' + m.range + ' м, кв. ' + grid(LRF.pt), 'me'); }
    else feed('Сначала измерьте дальность биноклем');
  } else m.range = clamp(m.range + d, 100, 2400);
  SS.updateTurUI();
};
HOOK.mortarInfo = function () { const m = B.mortarMode; const r = m ? m.range : 0; return { range: r, tof: Math.round(7 + r / 260) }; };
HOOK.fireMortar = function () {
  const m = B.mortarMode; if (!m) return;
  if (m.ammo == null) m.ammo = MORT_AMMO;
  if (m.ammo <= 0) { feed('Мин нет — миномёт пуст', 'bad'); return; }
  m.ammo--;
  const dir = _v.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
  const tgt = m.pos.clone().addScaledVector(dir, m.range);
  const tof = 7 + m.range / 260;
  const w = SS.windAt(tgt.z, SS.getSimT());
  tgt.x += w[0] * tof * 0.25; tgt.z += w[1] * tof * 0.25;
  callArtillery(tgt, 1, 4 + m.range * 0.012, PL.team, tof, 1.5, true, 'mortar');
  B.lastMortar = { pos: tgt.clone(), t: B.t + tof };
  mortarThump(0); SHAKE.a += 0.03;
  SS.fxPuff(m.pos.clone().add(_v2.set(0, 1.4, 0)), 0xcfcac0, 0.6, 3, 2, _v3.set(0, 1.2, 0), 0.7);
  feed('Выстрел! ' + m.range + ' м, азимут ' + Math.round(((-P.yaw * 180 / Math.PI) % 360 + 360) % 360) + '°, подлёт ' + Math.round(tof) + ' с');
};
HOOK.noJump = () => !!(B.mounted || B.mortarMode || HOOK.chute || PL.downed || B.veh);

/* ================= обнаружение ================= */
function enemiesOf(team) {
  const list = units.filter((u) => u.team !== team && u.alive);
  if (PL.alive && PL.team !== team) list.push(PL);
  return list;
}
function friendsOf(team) { return units.filter((u) => u.team === team && u.alive); }
function share(team, e, who) {
  if ((e.isPlayer ? PL.team : e.team) === team) return;   // свой — не цель, даже если попал по своим
  const pos = e.isPlayer ? PL.pos.clone() : e.pos.clone();
  const k = TK[team].get(e);
  if (k) { k.pos.copy(pos); k.t = B.t; if (who && who.recon && B.tgt) reconReport(team, e, pos, who); return; }
  TK[team].set(e, { pos, t: B.t });
  if (B.tgt) reconReport(team, e, pos, who);
  if (team === 'h' && !B.alarm) raiseAlarm('Противник, кв. ' + grid(pos) + ', ' + Math.round(pos.distanceTo(new V3(0, 0, HILL.cz))) + ' м');
  if (team === 'h') B.contactT = B.t;
  if (team === 'r') B.rContactT = B.t;
}
function know(u, e, amount) {
  if (!e || !e.alive || !u.aw || (e.isPlayer ? PL.team : e.team) === u.team) return;   // огонь своих (рикошет, промах) не делает своего врагом
  if (opMum(u)) { opWhiz(u, e.isPlayer ? PL.pos : e.pos); return; }   // тихий выстрел: пуля рядом настораживает, но не показывает стрелка
  const c = Math.min(2, (u.aw.get(e) || 0) + amount);
  u.aw.set(e, c);
  if (c >= 1) { if (c - amount < 1 && VO() && !isBot(u) && u !== PL && u.pos) { const d = (e.isPlayer ? PL.pos : e.pos).distanceTo(u.pos); if (d < 160) VO().shout('contact', u, { cd: 14, r: 50 }); } share(u.team, e, u); }
}
const _pe = new V3(), _pt = new V3();
function perceive(u, dt) {
  if (B.op && B.op.def.mute) return;   // в дуэли высматривает сам игрок, снайперов ведёт своя модель
  u.pt -= dt; if (u.pt > 0) return;
  const tick = rnd(0.35, 0.55); u.pt = tick;
  const robot = isBot(u);
  const night = isNight();
  const maxR = robot ? 1500 : night ? 1000 : 1400;
  eyeOf(u, _pe);
  const list = enemiesOf(u.team);
  let budget = 9;
  const n0 = Math.floor(Math.random() * Math.max(1, list.length));
  for (let li = 0; li < list.length; li++) {
    const e = list[(li + n0) % list.length];
    const ep = e.isPlayer ? PL.pos : e.pos;
    const dx = ep.x - u.pos.x, dz = ep.z - u.pos.z, d = Math.hypot(dx, dz);
    let c = u.aw.get(e) || 0;
    if (d > maxR) { if (c) u.aw.set(e, Math.max(0, c - 0.1 * tick)); continue; }
    if (B.op && B.op.quiet && u.team !== B.side) { opSee(u, e, ep, d, c, tick); continue; }   // спецоперация: пока не подняли тревогу — своя модель заметности
    if (budget <= 0 && d > 40 && c < 1) continue;
    if (d > 650 && c < 0.3 && Math.random() < 0.45) continue;
    if (B.op && B.op.def.spotR && u.team !== B.side && d > (B.t - (e.isPlayer ? PL.firedT : e.firedT || -99) < 3 ? 420 : B.op.def.spotR)) { if (c) u.aw.set(e, Math.max(0, c - 0.15 * tick)); continue; }   // замаскированный наблюдатель издали не виден, пока не стреляет
    if (B.op && B.op.def.night && u.team !== B.side && !u.nvg && d > (B.t - (e.isPlayer ? PL.firedT : e.firedT || -99) < 2 ? 160 : 75) && lightAt(ep) < 0.5) { if (c) u.aw.set(e, Math.max(0, c - 0.12 * tick)); continue; }   // без ночника дальше 75 м в темноте не видно — можно оторваться
    budget--;
    const ang = Math.abs(angDiff(faceYaw(dx, dz), u.yaw + u.head));
    const fired = B.t - (e.firedT || -99) < 2.5;
    const mvE = e.isPlayer ? P.moving * (P.sprint || P.gunRun ? 1.6 : 1) * (P.stance === 2 ? 0.3 : P.stance === 1 ? 0.6 : 1) : Math.min(1, e.vel.length() / 3);
    const near = d < 16 || d < 10 + 20 * mvE || (fired && d < 60);   // рядом, слышно шаги или выстрел
    // экипаж техники: перископы и командирская башенка — обзор почти круговой
    if (!near && ang > (robot ? 1.2 : u.veh ? 2.5 : 1.0) && !(fired && d < 450)) { u.aw.set(e, Math.max(0, c - 0.15 * tick)); continue; }
    const eh = e.veh && vHid(e) ? e.veh : null;
    if (e.isPlayer) _pt.copy(camera.position); else if (eh) aimPointOf(e, 'torso', _pt); else if (isBot(e)) zonePoint(e, 'torso', _pt); else zonePoint(e, 'head', _pt);
    if (!los(_pe, _pt, u.veh, eh)) { u.aw.set(e, Math.max(0, c - 0.2 * tick)); continue; }
    let rate = (robot ? 2.4 : 1.7) * (Math.pow(Math.max(0, 1 - d / maxR), 1.2) + (near ? 3 : 0));
    let ex = 1;
    if (e.isPlayer) ex = P.stance === 2 ? 0.35 : P.stance === 1 ? 0.6 : 1;
    else if (!isBot(e)) ex = e.crouch > 0.5 ? 0.3 : 1;
    else ex = e.crawl ? 0.5 : e.crouch > 0.5 ? 0.6 : 1;
    if (inForest(ep)) ex *= 0.35;
    const fb = forestBetween(_pe, _pt); if (fb > 35) ex *= 0.08; else if (fb > 14) ex *= 0.4;
    const sm = smokeBetween(_pe, _pt); ex *= robot ? 1 - sm * 0.85 : 1 - sm * 0.97;
    const mv = e.isPlayer ? P.moving : Math.min(1, e.vel.length() / 3);
    ex *= 1 + mv * 0.8;
    if (fired) ex *= 3;
    if (!robot) { let lt = lightAt(ep); if (u.nvg) lt = Math.max(lt, isDark() ? 0.45 : 0.65); if (e.laser && e.laser.l.visible) lt = Math.max(lt, 0.85); ex *= lt; }
    else if (isDark() && !e.isPlayer && e.team === 'h' && e.chute) ex *= 1.5;
    if (ang > 0.6 && !near) ex *= 0.5;
    c = Math.min(2, c + rate * ex * tick);
    u.aw.set(e, c);
    if (c >= 1) share(u.team, e, u);
  }
}
// игрок тоже замечает врагов сам: что видно в кадре (с учётом оптики, дыма, леса, темноты) — помечается для него и для своих
const _ppv = new V3(), _ppc = new V3();
function playerPerceive(dt) {
  B.ppT = (B.ppT || 0) - dt; if (B.ppT > 0) return; const tick = 0.3; B.ppT = tick;
  if (!PL.aw) PL.aw = new Map();
  const zoom = clamp(70 / (camera.fov || 70), 1, 12), dark = isDark(), vm = SS.VIS && SS.VIS.mode;
  const maxR = Math.min(1400, 260 * Math.sqrt(zoom) * (dark && vm === 'off' ? 0.45 : 1));
  _ppc.copy(camera.position); camera.updateMatrixWorld();
  for (const e of units) {
    if (!e.alive || e.team === PL.team || e.isPlayer) continue;
    const d = e.pos.distanceTo(PL.pos); let c = PL.aw.get(e) || 0;
    const fired = B.t - (e.firedT || -99) < 2.5;
    const heard = d < 14 || (fired && d < 70);
    if (d > maxR && !heard) { if (c) PL.aw.set(e, Math.max(0, c - 0.3 * tick)); continue; }
    aimPointOf(e, 'torso', _ppv);
    const pr = _pt.copy(_ppv).project(camera), onScr = pr.z < 1 && Math.abs(pr.x) < 0.95 && Math.abs(pr.y) < 0.95;
    if (!onScr && !heard) { PL.aw.set(e, Math.max(0, c - 0.25 * tick)); continue; }
    if (!los(_ppc, _ppv, B.veh && B.veh.v, e.veh && vHid(e) ? e.veh : null)) { PL.aw.set(e, Math.max(0, c - 0.3 * tick)); continue; }
    let ex = isBot(e) ? (e.crawl ? 0.5 : 1) : e.crouch > 0.5 ? 0.45 : 1;
    if (inForest(e.pos)) ex *= 0.4;
    const fb = forestBetween(_ppc, _ppv); if (fb > 35) ex *= 0.1; else if (fb > 14) ex *= 0.45;
    if (vm !== 'thermal') ex *= 1 - smokeBetween(_ppc, _ppv) * 0.95;
    if (vm === 'off') ex *= Math.max(0.15, lightAt(e.pos));
    ex *= 1 + Math.min(1, e.vel.length() / 3) * 0.8; if (fired) ex *= 3;
    const cen = Math.max(0, 1 - Math.hypot(pr.x, pr.y));   // ближе к центру кадра — замечаем быстрее
    if (B.op && B.op.def.mute) {   // дуэль: метка появляется, только если задержать на снайпере оптику
      const on = Math.hypot(pr.x * camera.aspect, pr.y) < 0.33 && zoom > 1.8, mv = e.state === 'move' || fired;
      c = on || (mv && c >= 1) ? Math.min(1.6, c + tick * (mv ? 2.2 : 1) / [1.6, 2.4, 3.4][B.op.diff]) : Math.max(0, c - 0.18 * tick); PL.aw.set(e, c); if (c >= 1) share(PL.team, e, null); continue;
    }
    const rate = 2.2 * (Math.pow(Math.max(0, 1 - d / maxR), 0.8) + (heard ? 2 : 0)) * (0.5 + cen);
    c = Math.min(2, c + rate * ex * tick); PL.aw.set(e, c);
    if (c >= 1) share(PL.team, e, null);
  }
}
// цель: кого вижу сейчас из известных, с учётом угрозы и распределения по отделению
// игрок на бегу, пригнувшись, лёжа или в наклоне — по нему труднее попасть
const pEvade = () => 1 + 0.9 * P.moving + (P.sprint ? 0.6 : P.gunRun ? 0.4 : P.slide ? 0.8 : 0) + (P.stance === 2 ? 0.35 : P.stance === 1 ? 0.15 : 0) + (Math.abs(P.leanV) > 0.3 ? 0.3 : 0);
function threat(t, from) {
  const p = t.isPlayer ? PL.pos : t.pos;
  const d = p.distanceTo(from.pos);
  let s = (1500 - d) / 1500;
  // экипаж техники: всё, что рядом, — в первую очередь (особенно гранатомётчики), а не дальние цели
  if (from.veh && !t.veh) s += (d < 250 ? (250 - d) / 250 * 2 : 0) + (t.cls === 'rpg' && d < 350 ? 1.5 : 0);
  if (t.isPlayer) return s + (B.veh ? (from.cls === 'rpg' ? 2.2 : B.veh.v.K.mass > 10000 ? -0.3 : 0.3) : 0);
  if (t.veh) return s + (t.veh.K.mass > 10000 ? (from.cls === 'rpg' ? 2.5 : from.cls === 'hmg' || from.cls === 'crew' ? 0.8 : -0.5) : from.cls === 'rpg' ? 2 : 0.4);
  if (isBot(t)) { s += t.cls === 'rocket' ? 0.4 : t.cls === 'heavy' ? 0.35 : t.cls === 'scout' ? 0.3 : 0; s += (1 - t.Z.torso.int) * 0.6; if (d < 200) s += 0.8; }
  else { s += t.cls === 'hmg' ? 1.4 : t.cls === 'mg' ? 0.6 : t.cls === 'rpg' ? 0.5 : t.cls === 'sniper' ? 0.45 : 0; if (t.crouch < 0.5) s += 0.4; }
  return s;
}
const EFF = { crew: 800, lead: 420, rifle: 420, medic: 380, mg: 800, sniper: 1100, rpg: 320, hmg: 800, mortar: 300, assault: 850, heavy: 950, rocket: 850, scout: 1400 };
function visibleNow(u, t) {
  eyeOf(u, _pe);
  if (t.isPlayer) _pt.copy(camera.position); else aimPointOf(t, isBot(t) ? 'torso' : 'head', _pt);
  if (!los(_pe, _pt, u.veh, t.veh && vHid(t) ? t.veh : null)) return false;
  const sm = smokeBetween(_pe, _pt);
  if (sm > (isBot(u) ? 0.8 : 0.6)) return false;
  return true;
}
// ближайший видимый противник в 40 м (проверка раз в ~0,25 с)
// скрытное задание: до тревоги противник не стреляет — сначала поднимает шум, и за эти секунды его можно снять
const opMum = (u) => B.op && B.op.quiet && B.op.def.stealth && u.team !== B.side;
function closeThreat(u, dt) {
  if (opMum(u)) return null;
  if ((u.ctT = (u.ctT || 0) - dt) > 0) { if (u.ct && (!u.ct.alive || (u.ct.isPlayer && (PL.downed || !PL.alive)))) u.ct = null; return u.ct; }
  u.ctT = rnd(0.2, 0.3); u.ct = null; u.ctD = 99;
  if (u.veh || u.nest || u.mortar) return null;
  let best = null, bd = 40;
  for (const [e, c] of u.aw) {
    if (c < 0.7 || !e.alive || e.vip || (e.veh && vHid(e)) || (e.isPlayer && (PL.downed || !PL.alive))) continue;
    const p = e.isPlayer ? PL.pos : e.pos, d = Math.hypot(p.x - u.pos.x, p.z - u.pos.z);
    if (d < bd && visibleNow(u, e)) { bd = d; best = e; }
  }
  u.ct = best; u.ctD = bd; return best;
}
function pickTarget(u, load) {
  if (opMum(u)) return null;
  let best = null, bs = -1e9;
  const rng = EFF[u.cls] || 500, sneak = B.op && B.op.quiet && B.op.def.stealth;   // скрытно группа помогает только вблизи — издали не палит
  for (const [e, c] of u.aw) {
    if (c < 1 || !e.alive || e.surrendered || e.vip || (e.seat === 'pass' && e.veh)) continue;   // «языка» берут живым — свои в него не стреляют
    const p = e.isPlayer ? PL.pos : e.pos;
    const d = p.distanceTo(u.pos); if (d > rng || (sneak && d > 75 && e !== B.op.shouter)) continue;
    let s = threat(e, u) - (load ? (load.get(e) || 0) * 0.35 : 0);
    if (u.squad && u.squad.focus === e) s += 0.5;
    if (s > bs) { bs = s; best = e; }
  }
  return best;
}
function chooseZone(m, t) {
  if (t.isPlayer) return 'torso';
  if (!isBot(t)) return m.cls === 'scout' ? 'head' : t.crouch > 0.5 ? (Math.random() < 0.6 ? 'head' : 'torso') : (Math.random() < 0.5 ? 'head' : 'torso');
  if (m.cls === 'sniper') return t.gone.has('head') ? 'torso' : 'head';
  if (m.cls === 'mg' || m.cls === 'rpg' || m.cls === 'hmg') return 'torso';
  // стрелки бьют в самую изношенную зону — вместе продавливают броню
  let best = 'torso', bs = Infinity;
  for (const z of ['torso', 'thighL', 'thighR', 'farmR', 'head']) { if (t.gone.has(z)) continue; const Z = t.Z[z]; const sc = Z.armor * Z.int + Z.hp * 8 + (z === 'torso' ? -300 : 0); if (sc < bs) { bs = sc; best = z; } }
  return best;
}

/* ================= стрельба ИИ ================= */
function muzzle(u, out) { return u.rig.gun.localToWorld(out.set(0, 0, isBot(u) ? (u.cls === 'heavy' ? -1.35 : u.cls === 'scout' ? -1.7 : -1.15) : -0.75)); }
function shootDir(org, tp, wp, D, err, spreadMrad) {
  const dir = tp.clone().sub(org).normalize();
  dir.applyAxisAngle(_v3.set(-dir.z, 0, dir.x).normalize(), SS.zeroAngle(wp) + SS.stdElev(wp, D * (1 + err)));
  const s = spreadMrad * 0.001; dir.x += gauss() * s; dir.y += gauss() * s; dir.z += gauss() * s;
  return dir.normalize();
}
// ближе 120 м проверяем линию от ствола, а не от глаз: видна голова над стеной — бьём в голову; ствол упёрся в препятствие — не стреляем в него, а меняем место
function aimClear(u, t, D) {
  if (D > 120 || (t.veh && vHid(t))) return true;
  if (u.acT > B.t && u.acFor === t) return u.acOk;
  u.acT = B.t + 0.25; u.acFor = t;
  const m = muzzle(u, new V3()), q = new V3(), free = (z) => { aimPointOf(t, z, q); const h = staticHit(m, q); return h == null || (1 - h) * m.distanceTo(q) < 0.12; };
  if (t.isPlayer) return (u.acOk = free('torso'));
  if (free('torso')) { if (u.cls !== 'sniper') u.aimZone = 'torso'; return (u.acOk = true); }
  if (free('head')) { u.aimZone = 'head'; return (u.acOk = true); }
  return (u.acOk = false);
}
function stepAside(u, t) {
  const tp = aimPointOf(t, 'head', new V3()), a0 = Math.random() * TAU, o = new V3(); let best = null, bs = 1e9;
  for (let i = 0; i < 12; i++) {
    const a = a0 + i * TAU / 12, r = i % 3 === 0 ? 2.2 : i % 3 === 1 ? 4 : 6.5, x = u.pos.x + Math.cos(a) * r, z = u.pos.z + Math.sin(a) * r;
    o.set(x, terrainH(x, z) + 1.4, z); if (staticHit(o, tp) != null) continue;
    const c = _v.set(u.pos.x, u.pos.y + 0.9, u.pos.z), e = _v2.set(x, o.y - 0.5, z), wall = staticHit(c, e) != null; const sc = r + (wall ? 6 : 0) + Math.random();
    if (sc < bs) { bs = sc; best = o.clone(); }
  }
  if (!best) { const p = t.isPlayer ? PL.pos : t.pos; best = p.clone().add(_v.set(gauss() * 5, 0, gauss() * 5)); }
  best.y = terrainH(best.x, best.z); sendTo(u, null, 0, best, true); u.run = true; u.sideT = B.t + 1.8;
}
function npcFireAt(u, tp, vel, spreadMrad, tracer, org) {
  if (opMum(u)) return;   // до тревоги часовые не стреляют ни по цели, ни «на подавление»
  const wp = u.wp;
  if (B.op) { if (!wp.silent) opLoud(u.pos); if (u.team !== B.side && !B.op.def.mute) spreadMrad *= (B.op.def.acc || [1.45, 1.12, 1])[B.op.diff]; }   // сложность задания — меткость противника
  org = org || muzzle(u, new V3());
  const D = org.distanceTo(tp);
  // упреждение по движущейся цели на глаз: чем дальше, тем больше ошибка (по бегущему на 700 м — промах на 2–3 м)
  const p = tp.clone(); if (vel) { const le = vel.x * vel.x + vel.z * vel.z > 1.5 && D > 120 ? gauss() * Math.min(0.6, D / 1000) : 0; p.addScaledVector(vel, D / (wp.mv * 0.8) * (1 + le)); }
  const dir = shootDir(org, p, wp, D, u.rangeErr, spreadMrad);
  const bb = SS.spawnBullet({ team: u.team, rf: wp, origin: org, dir, mv: wp.mv + gauss() * 3, tracer, owner: u, dt: 0.003 }); if (bb && B.finishing) bb.aimDown = true;
  if (!wp.silent) flashFX(org, wp.g > 10);
  if (Math.random() < 0.22 && Math.abs(org.x - camera.position.x) + Math.abs(org.z - camera.position.z) < 60) SS.fxPuff(org, 0xd8d4cc, 0.1, 0.55, 0.8, dir.clone().multiplyScalar(1.5), 0.25);
  u.kick = 1; u.mag--; u.firedT = wp.silent ? B.t - 2.1 : B.t;
  if (!wp.silent) SS.sndShotFar(org.distanceTo(camera.position), wp.g > 10 || u.cls === 'mg', isBot(u), org); else if (org.distanceTo(camera.position) < 40) SS.sfx('click', 0.35);
}
function launchAt(u, tgtPoint, D, spread) {
  const org = u.rig.pod ? u.rig.pod.localToWorld(new V3(0, 0.05, -0.35)) : muzzle(u, new V3()).addScaledVector(_v.set(-Math.sin(u.yaw), 0, -Math.cos(u.yaw)), 0.5);
  const dir = tgtPoint.clone().sub(org).normalize();
  dir.applyAxisAngle(_v3.set(-dir.z, 0, dir.x).normalize(), HOOK.rocketElev(D * (1 + u.rangeErr)));
  dir.x += gauss() * spread; dir.y += gauss() * spread * 0.7; dir.normalize();
  launchRocket(org, dir, u.team, false, u);
  u.kick = 1;
}

/* ================= передвижение ================= */
function sendTo(u, spot, delay, pos, force) {
  if (!force && u.orderT && B.t < u.orderT) return;
  if (u.carry) return;
  u.prone = false;
  if (u.spot && u.spot !== spot) u.spot.used = null;
  u.spot = spot || null; if (spot) spot.used = u;
  u.slot = spot && spot.pp ? spot : null;
  u.dest = spot ? spot.pos.clone() : pos ? pos.clone() : null;
  if (!u.dest) return;
  if (B.match) clampArena(u.dest, 2);
  u.after = null;
  const onTop = ELEV.length && elevY(u.pos.x, u.pos.z) > 4;
  if (spot && spot.via && !onTop) { u.after = u.dest; u.dest = spot.via.clone(); }
  else if (onTop && !(spot && spot.mill)) { const e = ELEV[0]; u.after = u.dest; u.dest = new V3(e.c.x, 0, e.c.z + e.lad[2] + 0.8); }
  u.state = 'move'; u.moveDelay = delay || 0; u.moveT = 0; u.bestL = null; u.progT = 0;
}
function moveUnit(u, dt, speed) {
  const d = _v.set(u.dest.x - u.pos.x, 0, u.dest.z - u.pos.z);
  const L = d.length();
  u.moveT = (u.moveT || 0) + dt;
  if (L < (u.bestL == null ? 1e9 : u.bestL) - 0.5) { u.bestL = L; u.progT = u.moveT; }
  const noProg = u.moveT - (u.progT || 0) > 5;
  if (L < 0.7 || u.moveT > 45 || (L < 3.5 && u.moveT > 6) || noProg) { u.bestL = null; u.progT = 0; if (u.after) { u.dest = u.after; u.after = null; u.moveT = 0; return false; } u.state = 'pos'; u.vel.set(0, 0, 0); u.moveT = 0; return true; }
  d.divideScalar(L);
  gridQuery(u.pos, u.pos, 3, _sep);
  for (const o of _sep) if (o !== u && o.alive && o.team === u.team && Math.abs(o.pos.x - u.pos.x) < 3 && Math.abs(o.pos.z - u.pos.z) < 3) { const ex = u.pos.x - o.pos.x, ez = u.pos.z - o.pos.z, d2 = ex * ex + ez * ez; if (d2 < 4 && d2 > 1e-4) { d.x += ex / d2 * 0.6; d.z += ez / d2 * 0.6; } }
  // игрока обходят заранее, а не бегут сквозь него
  if (PL.alive && !B.veh && PL.healer !== u && L > 1.2) { const ex = u.pos.x - P.x, ez = u.pos.z - P.z, d2 = ex * ex + ez * ez; if (d2 < 6 && d2 > 1e-4) { const k = 1.3 / Math.max(0.5, d2), s = -ex * d.z + ez * d.x >= 0 ? 1 : -1; d.x += ex * k - d.z * s * k * 0.6; d.z += ez * k + d.x * s * k * 0.6; } }
  const ax = u.pos.x + d.x * 1.8, az = u.pos.z + d.z * 1.8;
  for (const cv of covers) {
    if (cv.ns || Math.abs(cv.c.x - ax) > 9 || Math.abs(cv.c.z - az) > 9) continue;
    const lx = (ax - cv.c.x) * cv.u.x + (az - cv.c.z) * cv.u.z, lz = (ax - cv.c.x) * cv.n.x + (az - cv.c.z) * cv.n.z;
    if (Math.abs(lx) < cv.mx[0] + 0.5 && Math.abs(lz) < cv.mx[2] + 0.5 && L > 2.5) { if (u.stCv !== cv) { u.stCv = cv; u.stS = lx >= 0 ? 1 : -1; } const s = u.stS; d.x += cv.u.x * s * 1.5; d.z += cv.u.z * s * 1.5; }
  }
  d.normalize();
  const gy = terrainH(u.pos.x, u.pos.z);
  const wade = gy < -0.6 ? 0.6 : 1;
  u.cs = lerp(u.cs || 0, speed * wade, Math.min(1, dt * 3.5));
  u.vel.set(d.x * u.cs, 0, d.z * u.cs);
  u.pos.x += u.vel.x * dt; u.pos.z += u.vel.z * dt;
  unitSolidPush(u.pos, 0.3);
  const cy = climbY(u.pos.x, u.pos.z);
  { const ty = terrainH(u.pos.x, u.pos.z) + cy * (isBot(u) ? 1.25 : 1), dy = ty - u.pos.y; if (PITS.length && Math.abs(dy) > 0.25 && Math.abs(dy) < 2) { u.pos.y += Math.sign(dy) * Math.min(Math.abs(dy), dt * (dy > 0 ? 2.6 : 5)); if (dy > 0) u.cs *= Math.exp(-dt * 6); } else u.pos.y = ty; }
  u.yaw += angDiff(faceYaw(d.x, d.z), u.yaw) * Math.min(1, dt * 6);
  return false;
}
function spotNear(team, from, toward, minD, maxD, lane) {
  if (B.match && !ADVM()) return spotNearM(team, from, toward, minD, maxD);
  let best = null, bs = Infinity;
  const wall = WALL(), att = wall || team === attTeam(), side = wall ? (team === 'h' ? 'h' : 'r') : (team === attTeam() ? 'r' : 'h');
  const tx = toward.x - from.x, tz = toward.z - from.z, tl = Math.hypot(tx, tz) || 1;
  const test = (p) => {
    if (p.used) return;
    const ox = p.pos.x - from.x, oz = p.pos.z - from.z;
    const along = (ox * tx + oz * tz) / tl;
    if (along < minD || along > maxD) return;
    const side = Math.abs(p.pos.x - (lane != null ? lane : from.x));
    if (side > 70) return;
    const sc = Math.abs(along - (minD + maxD) / 2) * 0.5 + side * 1.0 + (p.forest ? -12 : 0) + Math.random() * 8;
    if (sc < bs) { bs = sc; best = p; }
  };
  for (const cv of covers) { if (Math.abs(cv.c.x - from.x) > maxD + 80 || Math.abs(cv.c.z - from.z) > maxD + 80) continue; for (const p of cv.pts[side]) test(p); }
  if (att) for (const p of forestSpots) test(p);
  for (const p of ROCKSP[side]) if (Math.abs(p.pos.x - from.x) < maxD + 80 && Math.abs(p.pos.z - from.z) < maxD + 80) test(p);
  else if (!wall) { for (const p of slots.front) test(p); for (const p of slots.rear) test(p); }
  return best;
}

/* ================= люди ================= */
function findPatient(u) {
  let best = null, bd = 1e9;
  const cand = units.filter((h) => h.team === u.team && h !== u && !h.healer && !h.carrier && ((h.alive && h.hp < 70) || (h.down && !h.alive && (canRevive(h, ADVM() ? 36 : 23) || (u.cls === 'medic' && !h.stab && !h.dead && !h.evac)))));
  if (PL.team === u.team && PL.alive && PL.downed && !PL.healer) cand.push(PL);
  else if (PL.team === u.team && PL.alive && !PL.robot && PL.hp < 70 && !PL.healer) cand.push(PL);
  for (const h of cand) {
    const p = h.isPlayer ? PL.pos : h.pos;
    const d = p.distanceTo(u.pos);
    const dn = h.isPlayer ? PL.downed : !h.alive;
    const lim = u.cls === 'medic' ? 90 : (h.isPlayer || h.squad === u.squad ? 25 : dn ? 12 : 0);
    if (d > lim) continue;
    const sc = d - (h.isPlayer ? 30 : 0) - (100 - h.hp) * 0.2;
    if (sc < bd) { bd = sc; best = h; }
  }
  return best;
}
function doHeal(u, dt) {
  const pt = u.patient;
  const ok = pt && (pt.isPlayer ? PL.alive : pt.alive || (pt.down && !pt.dead && !pt.evac && !pt.carrier && (canRevive(pt) || (u.cls === 'medic' && !pt.stab))));
  if (!ok) { u.patient = null; if (pt) pt.healer = null; u.state = 'pos'; if (u.home) sendTo(u, u.home, 0.3); return; }
  const pp = pt.isPlayer ? PL.pos : pt.pos;
  if (!pt.isPlayer && !pt.alive && !pt.smoked && u.smokes > 0 && !sheltered(pt.pos)) { const th = threatNear(pt, 250); if (th) { pt.smoked = B.t; const dir = th.clone().sub(pp).setY(0).normalize(); throwSmoke(u, pp.clone().addScaledVector(dir, 14)); if (isFriend(u.team) && Math.random() < 0.6) feed(clsName(u.cls) + ': дым! Иду к раненому!', 'me'); } }
  u.dest = pp.clone().add(_v.set(0.6, 0, 0.45));
  if (Math.hypot(u.pos.x - pp.x, u.pos.z - pp.z) > 2.3) { u.crouchT = 0.3; moveUnit(u, dt, u.speed * 0.9); u.state = 'heal'; u.mv = lerp(u.mv, 1, dt * 5); return; }
  u.mv = lerp(u.mv, 0, dt * 6); u.vel.set(0, 0, 0); u.crouchT = 1; u.healing = true;
  u.yaw += angDiff(faceYaw(pp.x - u.pos.x, pp.z - u.pos.z), u.yaw) * Math.min(1, dt * 4);
  u.healT += dt;
  if (u.healT > 3.2) {
    u.healT = 0; u.healing = false; u.kits--;
    const amt = u.cls === 'medic' ? 25 : 10;
    if (pt.isPlayer && PL.downed) revivePlayer(amt, u);
    else if (!pt.isPlayer && !pt.alive && canRevive(pt)) reviveUnit(pt, amt, u);
    else if (!pt.isPlayer && !pt.alive && ADVM()) { /* поздно: не поднять — боец возродится */ }
    else if (!pt.isPlayer && !pt.alive) { pt.stab = true; if (isFriend(pt.team)) feed(clsName(u.cls) + ' остановил кровь (' + clsName(pt.cls) + '). Тащите его в медпункт', 'me'); }
    else if (pt.isPlayer) { PL.hp = Math.min(100, PL.hp + amt); medicTreat(); PL.calledMedic = false; feed(clsName(u.cls) + ' перевязал вас: +' + amt, 'me'); }
    else { pt.hp = Math.min(100, pt.hp + amt); if (VO()) VO().shout('medic', u, { cd: 16, r: 22 }); if (pt.squad === PL.squad || Math.random() < 0.3) feed(clsName(u.cls) + ' перевязал бойца (' + clsName(pt.cls) + ')'); }
    pt.healer = null; u.patient = null; u.state = 'pos';
    if (u.home) sendTo(u, u.home, 0.5);
  }
}
function updateHuman(u, dt) {
  perceive(u, dt);
  if (u.chute) { u.mv = 0; u.vel.set(0, 0, 0); u.crouchT = 0; return; }
  if (u.carry) { carryStep(u, dt); return; }
  if (u.surrendered && !u.cap) { u.mv = lerp(u.mv, 0, dt * 6); u.vel.set(0, 0, 0); u.crouchT = 1; u.target = null; u.head = lerp(u.head, 0, dt * 2); if (u.rig && u.rig.gun) u.rig.gun.visible = false; return; }
  if (u.toCrew && crewArrive(u)) return;
  if (u.toVeh && vehArrive(u)) return;
  if (u.state === 'camp') { u.crouchT = 1; u.mv = lerp(u.mv, 0, dt * 6); u.vel.set(0, 0, 0); u.scan += dt * 0.3; u.head = lerp(u.head, Math.sin(u.scan + u.id) * 0.6, dt * 2); return; }
  u.cool -= dt; u.supp = Math.max(0, Math.min(u.supp, 9) - dt * 0.8); u.reloadT = Math.max(0, u.reloadT - dt); u.st -= dt;
  if (u.reloadT <= 0 && u.mag <= 0) { u.reloadT = u.cls === 'mg' ? 5.5 : u.cls === 'rpg' ? 4 : 2.6; u.mag = u.cls === 'mg' ? 100 : u.cls === 'sniper' ? 10 : u.cls === 'rpg' ? 1 : 30; }
  // расчёты и экипажи техники
  if (u.veh) { vehCrew(u, dt); return; }
  if (u.nest) { hmgCrew(u, dt); return; }
  if (u.mortar) { u.crouchT = 0.75; u.mv = 0; const m = u.mortar; u.yaw += angDiff(faceYaw(-m.pos.x * 0 + 0, -1), u.yaw) * 0.05; if (u.healT > 0) u.healT = 0; return; }
  // перевязка
  if (u.patient || u.state === 'heal') { doHeal(u, dt); return; }
  if (u.kits > 0 && u.supp < 2 && (u.cls === 'medic' || Math.random() < 0.02)) {
    const p = findPatient(u);
    if (p && (u.cls === 'medic' || p.isPlayer || p.hp < 45)) { u.patient = p; p.healer = u; u.home = u.spot; if (u.spot) { u.spot.used = null; u.spot = null; } u.state = 'heal'; u.healT = 0; if (p.isPlayer && isFriend(u.team)) feed(clsName(u.cls) + ': держись, иду к тебе!', 'me'); return; }
  }
  // раненый отходит
  if (!WALL() && u.team === defTeam() && u.hp < 35 && !u.retreated && u.state !== 'move' && !inRear(u)) {
    const s = slots.rear.filter((q) => !q.used).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0];
    if (s) { sendTo(u, s, 0); u.retreated = true; }
  }
  // приказы тройке игрока
  const sq = u.squad;
  if (sq && sq.player && sq.order === 'follow' && u.state !== 'move' && !(B.op && B.op.frz) && B.t - (u.followT || 0) > 1.2) {
    u.followT = B.t;
    const off = sq.members.indexOf(u), sn = B.op && B.op.quiet && B.op.def.stealth, bk = sn ? 9 + off * 2 : 3.5;   // скрытно — цепочкой позади, чтобы не выдать разведчика
    const fx = PL.pos.x + Math.cos(P.yaw) * (off - 1) * 3.2 + Math.sin(P.yaw) * bk, fz = PL.pos.z - Math.sin(P.yaw) * (off - 1) * 3.2 + Math.cos(P.yaw) * bk;
    if (Math.hypot(u.pos.x - fx, u.pos.z - fz) > (sn ? 8 : 4)) {
      const s = slotsNear(fx, fz, 6);
      if (s) sendTo(u, s, off * 0.3); else sendTo(u, null, off * 0.3, new V3(fx, 0, fz));
    }
  }
  if (B.op && B.op.def.unit && u.state !== 'move' && B.op.def.unit(u, dt)) return;
  // внезапный контакт: противник рядом и виден — он и есть цель; в упор не бегут мимо и не прячутся, а стреляют
  const hush = B.op && B.op.hush && u.team === B.side, ct = hush ? null : closeThreat(u, dt);
  if (ct) {
    if (u.target !== ct) { u.target = ct; u.aimZone = 'torso'; if (!(u.aimT > 0)) u.aimT = 0; }
    if (u.ctD < 9 && u.st > 0) u.st = 0;
    if (u.state === 'move' && u.ctD < 22 && !(u.sideT > B.t) && !u.carry && !u.toVeh && !u.toCrew && !(u.hp < 35 && u.ctD > 12)) {
      if (u.spot) { u.spot.used = null; u.spot = null; }
      u.state = 'pos'; u.dest = null; u.after = null; u.vel.set(0, 0, 0); u.moveDelay = 0; u.run = false;
      u.cqbT = B.t + rnd(2.5, 4); u.hideT = Math.max(u.hideT || 0, B.t + 3); u.spreadT = Math.max(u.spreadT || 0, B.t + 4);
      if (isFriend(u.team) && u.squad === PL.squad && Math.random() < 0.4) feed('Тройка: ' + clsName(u.cls) + ' — контакт в упор!');
    }
  }
  if (u.state === 'move') {
    if (u.moveDelay > 0) { u.moveDelay -= dt; u.crouchT = 1; u.mv = lerp(u.mv, 0, dt * 6); return; }
    u.crouchT = u.supp > 1.5 ? 0.45 : 0;
    if (u.supp > 3.5 && !(u.orderT > B.t) && !u.carry && B.t > (u.hideT || 0) && u.dest && u.pos.distanceTo(u.dest) > 15) {
      u.hideT = B.t + rnd(6, 10);
      const sp = nearCover(u, 14); if (sp) { sendTo(u, sp, 0); u.run = true; if (isFriend(u.team) && u.squad === PL.squad && Math.random() < 0.5) feed('Тройка: ' + clsName(u.cls) + ' — плотный огонь, залёг!'); return; }
    }
    const sp = u.speed * (u.run ? 1.5 : 1) * (u.hp < 40 ? 0.45 : 1) * (u.supp > 1.5 ? 0.7 : 1);
    if (moveUnit(u, dt, sp)) { u.st = rnd(0.3, 1); u.crouchT = 1; u.run = false; }
    u.mv = lerp(u.mv, 1, dt * 5);
    // огонь на ходу в ближнем бою (неприцельно, короткими)
    const mt = u.target && u.target.alive ? u.target : null;
    if (mt && u.cls !== 'rpg' && ((u.cls !== 'sniper' && u.cls !== 'medic') || (u.ct === mt && u.ctD < 25)) && u.reloadT <= 0 && u.mag > 0) {
      u.cool -= 0; if (u.cool <= 0) {
        const tq = aimPointOf(mt, 'torso', new V3()), Dm = tq.distanceTo(u.pos);
        if (Dm < 60 && visibleNow(u, mt)) { if (u.burst <= 0) u.burst = Math.round(rnd(2, 4)); npcFireAt(u, tq, mt.isPlayer ? PL.vel : mt.vel, 7 * (1 + Dm / 60) * (mt.isPlayer ? pEvade() : 1), S.tracers && Math.random() < 0.25 ? 0xff9a3c : 0); u.burst--; u.cool = u.burst > 0 ? 60 / u.wp.rpm : rnd(0.35, 0.7); }
        else u.cool = 0.3;
      }
    }
    return;
  }
  u.mv = lerp(u.mv, 0, dt * 6); u.vel.set(0, 0, 0);
  if (fearStep(u, dt)) return;
  if (hush) { opHush(u, dt); return; }
  // голова: осмотр сектора или слежение за целью
  const t = u.target && u.target.alive ? u.target : null;
  u.scan += dt * (0.5 + 0.2 * Math.sin(u.id));
  const baseYaw = u.slot ? u.slot.yaw : u.yaw;
  const inCover = !!u.spot;
  // огонь по точке / подавление по приказу
  const autoCover = !opMum(u) && !u.ct && sq && !sq.player && ((u.coverT > B.t && u.cls !== 'rpg' && u.cls !== 'medic') || (!sq.static && (u.cls === 'mg' || (u.cls === 'rifle' && u.id % 2) || u.cls === 'lead'))) && u.state === 'pos' && (!u.target || !u.target.alive || B.t - (u.seenT || 0) > 3) && Math.random() < 0.985;
  if (sq && ((sq.player && (sq.order === 'fire' || sq.order === 'cover') && B.t < sq.orderT) || autoCover) && u.reloadT <= 0 && u.supp < 3.5) {
    let pt = null;
    if (sq.order === 'fire' && sq.firePt) pt = sq.firePt.clone().add(_v.set(gauss() * 4, 1 + Math.random(), gauss() * 4));
    else { const dg = (u.cls === 'mg' || u.coverT > B.t) ? tgtFor(u.team, u.pos, 30, 600) : null; if (dg) pt = dg.pos.clone().add(_v.set(gauss() * 4, 1.2, gauss() * 4)); else { const k = [...TK[u.team].values()].filter((q) => B.t - q.t < 30).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0]; if (k) pt = k.pos.clone().add(_v.set(gauss() * 3, 1.4, gauss() * 3)); } }
    if (pt && autoCover && pt.distanceTo(u.pos) > 520) pt = null;
    if (pt && autoCover && !u.nest) {   // не «подавлять» стену в двух шагах перед собой
      const L = pt.distanceTo(u.pos);
      if (L < 90 && u.cool <= 0) { const h = staticHit(muzzle(u, new V3()), pt); if (h != null && (1 - h) * L > 5) { pt = null; if (L < 60 && (u.nv = (u.nv || 0) + 0.2) > 3 && (B.match && !ADVM() || !u.spot)) { u.nv = 0; const e = [...TK[u.team].entries()].find(([q, k]) => (q.isPlayer ? PL.alive : q.alive) && B.t - k.t < 30 && k.pos.distanceTo(u.pos) < 60); if (e) { stepAside(u, e[0]); return; } } } }
    }
    if (pt) {
      u.crouchT = 0;
      u.yaw += angDiff(faceYaw(pt.x - u.pos.x, pt.z - u.pos.z), u.yaw) * Math.min(1, dt * 5); u.head = lerp(u.head, 0, dt * 4);
      if (u.crouch < 0.3 && u.cool <= 0 && u.cls !== 'rpg') {
        if (u.burst <= 0) u.burst = u.cls === 'mg' ? Math.round(rnd(6, 10)) : Math.round(rnd(2, 4));
        npcFireAt(u, pt, null, 5, S.tracers && Math.random() < (u.cls === 'mg' ? 0.5 : 0.25) ? 0xff9a3c : 0);
        u.burst--; u.cool = u.burst > 0 ? 60 / u.wp.rpm : rnd(0.6, 1.2);
      }
      return;
    }
  }
  // прижат вплотную: пять секунд лежать под носом у врага — верная смерть, идёт на рывок
  if (t && u.ct && u.ctD < 20 && u.supp > 5.5 && !u.nest && !u.mortar) { if ((u.pinT = (u.pinT || 0) + dt) > 4) { u.pinT = 0; u.supp = 1.5; u.st = 0; stepAside(u, t); return; } } else if (u.pinT > 0) u.pinT -= dt;
  if (!t || u.reloadT > 0 || u.supp > (u.ct && u.ctD < 20 ? 5.5 : 3) || u.st > 0) {
    u.crouchT = inCover ? 1 : 0.6; u.aimT = 0;
    // часовой: выглядывает и осматривает сектор
    if (u.sentry && u.supp < 1.5 && u.reloadT <= 0) u.crouchT = Math.sin(u.scan * 0.37 + u.id) > 0.3 ? 0.15 : 1;
    u.head = lerp(u.head, Math.sin(u.scan) * 0.95, dt * 3);
    u.yaw += angDiff(baseYaw, u.yaw) * Math.min(1, dt * 2);
    if (!t || !t.alive) u.target = pickTarget(u, u.team === 'h' ? B.load : B.loadR);
    return;
  }
  u.crouchT = 0;
  const tp = aimPointOf(t, u.aimZone, _v3);
  const want = faceYaw(tp.x - u.pos.x, tp.z - u.pos.z);
  u.yaw += angDiff(want, u.yaw) * Math.min(1, dt * 5);
  u.head = lerp(u.head, 0, dt * 6);
  const D = Math.hypot(tp.x - u.pos.x, tp.z - u.pos.z);
  u.pitch = Math.atan2(tp.y - (u.pos.y + 1.45), D);
  u.grenT = (u.grenT || 0) - dt;
  if (u.gren > 0 && u.grenT <= 0 && D < 28 && D > 8 && u.supp < 3) {
    u.grenT = rnd(5, 9);
    if (Math.random() < 0.7) { const from = u.pos.clone().add(_v.set(0, 1.7, 0)); const to = (t.isPlayer ? PL.pos : t.pos).clone(); to.x += gauss() * 1.5; to.z += gauss() * 1.5; throwGrenade(from, lobVel(from, to, 0.9 + D / 30), u.team, false, u); u.gren--; u.kick = 1; u.cool = 1; if (isFriend(u.team)) vSay('Граната!', u, { force: true }); if (isFriend(u.team) && Math.random() < 0.5) feed(clsName(u.cls) + ': граната!'); return; }
  }
  // ближний бой (до 50 м): не стоять в открытую, обходить, раненым — назад
  if (D < 50 && D >= 18 && u.state !== 'move' && B.t > (u.cqbT || 0) && !u.nest && !u.mortar) {
    u.cqbT = B.t + rnd(4, 7);
    const tpc = tp.clone(), away = new V3(u.pos.x - tp.x, 0, u.pos.z - tp.z).normalize();
    if (u.hp < 40) { const sp = spotNear(u.team, u.pos, tpc, -30, -6, u.pos.x); if (sp) sendTo(u, sp, 0); else sendTo(u, null, 0, u.pos.clone().addScaledVector(away, 16)); u.run = true; return; }
    if (!u.spot) { const sp = spotNear(u.team, u.pos, tpc, -14, 12, u.pos.x); if (sp) { sendTo(u, sp, 0); u.run = true; return; } }
    if (sq && !sq.player && u.cls === 'rifle' && B.t > (sq.flankT || 0) && sq.members.filter((m) => m.alive).length >= 3) {
      sq.flankT = B.t + 9; const sd = Math.random() < 0.5 ? -1 : 1;
      const p = u.pos.clone().add(new V3(-away.z * sd * 18 - away.x * 6, 0, away.x * sd * 18 - away.z * 6));
      const sp = spotNear(u.team, p, tpc, -10, 10, p.x); if (sp) sendTo(u, sp, 0.2); else sendTo(u, null, 0.2, p); u.run = true;
      if (isFriend(u.team) && Math.random() < 0.3) feed(clsName(u.cls) + ': обхожу сбоку!');
      return;
    }
  }
  if (u.crouch > 0.3) return;
  u.aimT += dt; u.expT += dt;
  if (u.expT > (u.cls === 'mg' ? 6 : 4) && inCover) { u.expT = 0; u.st = rnd(1.5, 3.5); return; }
  const cqb = D < 60;
  if (u.cool > 0 || u.aimT < (u.cls === 'sniper' ? 1.2 : cqb ? (t.isPlayer ? 0.55 : 0.22) : t.isPlayer ? 0.7 : 0.45) * (B.skill ? skillOf(u).react : 1) * (u.vet ? 0.8 : 1)) return;
  if (!visibleNow(u, t)) {
    u.cool = 0.5; u.target = null;
    // близко, но не видно — не стоим по разные стороны одной стены: обходим (обороняющий рубеж остаётся на месте)
    if (D < 60 && !isBot(u) && !u.nest && !u.mortar && !u.ags && u.state !== 'move' && ((B.match && !ADVM()) || !u.spot || (sq && sq.phase === 'assault')) && (u.nv = (u.nv || 0) + 1) > 3) { u.nv = 0; stepAside(u, t); }
    return;
  }
  u.seenT = B.t; u.nv = 0;
  const acc = 1 + 1.6 * Math.exp(-u.aimT * 1.5);
  // стресс боя: в среднем ~70% от «тировой» меткости, под огнём хуже
  const stress = 1.25 * (1 + Math.min(4, u.supp) * 0.12) * (u.hp < 50 ? 1.2 : 1);
  const base = ({ rifle: 2.6, lead: 2.5, medic: 2.8, mg: 2.0, sniper: 0.55, rpg: 1 }[u.cls] || 2.6) * (u.vet ? 0.82 : 1) * (u.cls === 'mg' && (u.prone || u.crouch > 0.5) ? 0.8 : 1) * acc * (1 + D / 700) * stress * (B.skill ? skillOf(u).spread : 1);
  const size = t.isPlayer ? 0.6 / pEvade() : isBot(t) ? 0.7 : 0.45;
  const pHit = Math.min(1, Math.pow(size / (base * 0.001 * D + 1e-3), 2));
  if (pHit < 0.035 && u.cls !== 'mg') { u.cool = 0.6; return; }
  const vel = t.isPlayer ? PL.vel : t.vel;
  if (!isBot(u) && u.cls !== 'rpg' && !aimClear(u, t, D)) {
    u.blk = (u.blk || 0) + 1; u.cool = 0.27; u.burst = 0;
    if (u.blk > 2 && u.state !== 'move' && !u.nest && !u.mortar && !u.ags) { u.blk = 0; stepAside(u, t); }
    return;
  }
  u.blk = 0;
  // ГП-25: по укрывшимся в траншее/за укрытием на 40–350 м — навесом ВОГ
  if (u.vog > 0 && !isBot(u) && D > 40 && D < 350 && B.t > (u.vogT || 0) && (t.isPlayer ? P.stance > 0 : t.crouch > 0.5 || t.state === 'pos') && Math.random() < 0.3) {
    const tp = aimPointOf(t, 'torso', new V3()); tp.y -= 0.6;
    launchGL(muzzle(u, new V3()), tp.clone().sub(u.pos).normalize(), u.team, false, u, tp);
    u.vog--; u.vogT = B.t + rnd(7, 13); u.cool = rnd(1.8, 2.6); u.aimT = 0; u.mag = Math.max(u.mag, 1);
    if (isFriend(u.team) && Math.random() < 0.3) vSay(pickR(['Выстрел!', 'ВОГом накрою!', 'Подствольник!']), u);
    return;
  }
  if (u.cls === 'rpg') {
    // по бронетехнике: в лоб не бьём, если можно зайти в борт или корму
    const tv = t.veh || (t.isPlayer && B.veh ? B.veh.v : null);
    if (tv && tv.K.mass > 10000 && D > 40 && B.t > (u.flankT || 0) && vehFaceFrom(tv, u.pos) === 'f' && tv.hp > tv.K.hp * 0.35 && Math.random() < 0.75) {
      u.flankT = B.t + rnd(25, 35);
      const sd = Math.sign((u.pos.x - tv.pos.x) * Math.cos(tv.yaw) - (u.pos.z - tv.pos.z) * Math.sin(tv.yaw)) || 1, c = Math.cos(tv.yaw), sn = Math.sin(tv.yaw), r = Math.min(90, Math.max(45, D * 0.75));
      const p = new V3(tv.pos.x + sd * r * c + 15 * sn, 0, tv.pos.z - sd * r * sn + 15 * c);
      const sp = nearCover({ pos: p, team: u.team, alive: true }, 20);
      if (sp) sendTo(u, sp, 0, null, true); else sendTo(u, null, 0, p, true);
      u.orderT = B.t + 16; u.run = true;
      if (isFriend(u.team) && Math.random() < 0.6) feed(clsName(u.cls) + ': захожу в борт ' + tv.K.name + '!');
      return;
    }
    if (D > 320 || D < 25) { u.cool = 1; return; }
    launchAt(u, aimPointOf(t, 'torso', new V3()), D, 0.006); u.mag--; u.cool = rnd(5, 7); u.expT = 99; u.firedT = B.t;
  } else if (u.cls === 'sniper') {
    npcFireAt(u, aimPointOf(t, u.aimZone, new V3()), vel, base, S.tracers && Math.random() < 0.5 ? 0xff9a3c : 0); u.cool = rnd(2.5, 4); u.aimT = 0.6;
  } else {
    if (u.burst <= 0) u.burst = u.cls === 'mg' ? Math.round(rnd(6, 12)) : cqb ? Math.round(rnd(3, 6)) : Math.round(rnd(2, 4));
    npcFireAt(u, aimPointOf(t, u.aimZone, new V3()), vel, base * (t.isPlayer ? pEvade() : 1), S.tracers && Math.random() < (u.cls === 'mg' ? 0.5 : 0.25) ? 0xff9a3c : 0);
    u.burst--;
    u.cool = u.burst > 0 ? 60 / u.wp.rpm : (cqb ? rnd(0.12, 0.3) : rnd(0.25, 0.55)) * (u.cls === 'mg' ? 1.2 : 1);
  }
}
// шаги ближайшего бегущего бойца: слышно, с какой стороны; чужой — чуть громче
function stepsTick(dt) {
  B.fsT = (B.fsT || 0) - dt; if (B.fsT > 0 || !PL.alive || B.veh || !SS.getAC()) return; B.fsT = 0.25;
  gridQuery(PL.pos, PL.pos, 16, _sep); let b = null, bd = 16;
  for (const u of _sep) { if (!u.alive || u.veh || u.chute || isBot(u) || u.state !== 'move') continue; const d = u.pos.distanceTo(PL.pos) * (u.team === PL.team ? 1 : 0.7); if (d < bd) { bd = d; b = u; } }
  if (!b) return; B.fsT = b.run ? 0.35 : 0.48; SS.stepSnd(b.run ? 1 : 0, 1.3 * Math.pow(1 - bd / 16, 1.5), SS.panOf(b.pos));
}
// боец и игрок не стоят в одной точке: подвижный боец отступает, расчёт у станка — на месте, обходит игрок
function plSep(dt) {
  if (!PL.alive || PL.downed || PL.robot || B.veh || HOOK.chute || B.mounted || B.mortarMode || P.jy > 0.6) return;
  gridQuery(PL.pos, PL.pos, 1, _sep);
  for (const u of _sep) {
    if (!u.alive || u.veh || u.chute || u.carry || u === PL.healer || B.drag === u || u.surrendered || Math.abs(u.pos.y - PL.pos.y) > 1.6) continue;
    let ex = u.pos.x - P.x, ez = u.pos.z - P.z, d = Math.hypot(ex, ez); const R = 0.8; if (d >= R) continue;
    if (d < 0.02) { ex = Math.cos(P.yaw); ez = -Math.sin(P.yaw); d = 1; }
    const k = Math.min(R - Math.min(d, R - 0.01), 3.2 * dt) / d;
    if (u.nest || u.mortar || u.ags || u.state === 'camp') { P.x -= ex * k; P.z -= ez * k; } else { u.pos.x += ex * k; u.pos.z += ez * k; unitSolidPush(u.pos, 0.3); }
  }
}
const inRear = (u) => u.pos.z > HILL.cz - 75;
function slotsNear(x, z, r) {
  let best = null, bd = r;
  for (const s of slots.front.concat(slots.rear)) { if (s.used) continue; const d = Math.hypot(s.pos.x - x, s.pos.z - z); if (d < bd) { bd = d; best = s; } }
  return best;
}
// расчёт «Корда»
function hmgCrew(u, dt) {
  const n = u.nest;
  const gunner = n.crew[0] === u && !(B.mounted === n);
  const back = _v.set(Math.sin(n.yaw), 0, Math.cos(n.yaw));
  const want = gunner ? n.pos.clone().addScaledVector(back, 0.95) : n.pos.clone().addScaledVector(back, 1.6).add(_v2.set(Math.cos(n.yaw) * 0.9, 0, -Math.sin(n.yaw) * 0.9));
  u.pos.x = want.x; u.pos.z = want.z; u.pos.y = terrainH(u.pos.x, u.pos.z);
  u.mv = 0; u.vel.set(0, 0, 0);
  if (!gunner) { u.crouchT = 0.8; u.yaw = n.yaw; u.head = lerp(u.head, Math.sin(u.scan += dt * 0.6) * 0.8, dt * 3); return; }
  u.crouchT = 0.35;
  let t = u.target && u.target.alive ? u.target : null;
  if (!t || Math.random() < 0.01) t = u.target = pickTarget(u, null);
  let aimP = null;
  if (t && t.pos.distanceTo(n.pos) < 800 && visibleNow(u, t)) aimP = aimPointOf(t, 'torso', new V3());
  else {
    // подавление по последним известным (только вблизи)
    const dg = tgtFor('h', n.pos, 30, 900);
    if (dg && Math.random() < 0.75) aimP = dg.pos.clone().add(_v3.set(gauss() * 4, 1.2, gauss() * 4));
    const k = aimP ? null : [...TK.h.entries()].filter(([e, q]) => e.alive && B.t - q.t < 15 && q.pos.distanceTo(n.pos) < 600).sort((a, b) => a[1].pos.distanceTo(n.pos) - b[1].pos.distanceTo(n.pos))[0];
    if (k && Math.random() < 0.5) aimP = k[1].pos.clone().add(_v3.set(gauss() * 3, 1.5, gauss() * 3));
  }
  if (!aimP) { n.piv.rotation.y += angDiff(n.yaw + Math.sin(u.scan += dt * 0.4) * 0.6, n.piv.rotation.y) * dt * 2; n.piv.rotation.x = lerp(n.piv.rotation.x, 0, dt * 2); u.yaw = n.piv.rotation.y; return; }
  const org = n.piv.position;
  const D = org.distanceTo(aimP);
  const wy = faceYaw(aimP.x - org.x, aimP.z - org.z), wp = Math.atan2(aimP.y - org.y, Math.hypot(aimP.x - org.x, aimP.z - org.z));
  n.piv.rotation.y += angDiff(wy, n.piv.rotation.y) * Math.min(1, dt * 3);
  n.piv.rotation.x = lerp(n.piv.rotation.x, wp + SS.stdElev(n.wp, D), Math.min(1, dt * 3));
  u.yaw = n.piv.rotation.y; u.pitch = n.piv.rotation.x * 0.5;
  if (Math.abs(angDiff(wy, n.piv.rotation.y)) > 0.05 || u.cool > 0) return;
  if (u.burst <= 0) u.burst = Math.round(rnd(8, 18));
  const muz = n.piv.localToWorld(new V3(0, 0.02, -1.75));
  const dir = new V3(0, 0, -1).applyQuaternion(n.piv.quaternion);
  const spr = 0.0015 * (1 + D / 1000);   // станковый пулемёт на треноге — кучно
  dir.x += gauss() * spr; dir.y += gauss() * spr; dir.normalize();
  SS.spawnBullet({ team: 'h', rf: n.wp, origin: muz, dir, mv: n.wp.mv, tracer: S.tracers ? 0xff5a26 : 0, owner: u, dt: 0.003 });
  flashFX(muz, true); u.firedT = B.t; n.firedT = B.t;
  SS.sndShotFar(muz.distanceTo(camera.position), true, false, muz);
  u.burst--; u.cool = u.burst > 0 ? 60 / n.wp.rpm : rnd(0.8, 1.6);
}

/* ================= роботы ================= */
function updateRobot(u, dt) {
  perceive(u, dt);
  if (u.mortarU) { u.vel.set(0, 0, 0); u.mv = lerp(u.mv, 0, dt * 4); u.crouchT = 1; u.kick *= 0.9; return; }
  if (B.t < (B.prepT || 0) && u.state !== 'move') { u.crouchT = 1; u.mv = lerp(u.mv, 0, dt * 4); u.vel.set(0, 0, 0); return; }
  u.cool -= dt; u.rocketCool -= dt; u.reloadT = Math.max(0, u.reloadT - dt);
  u.stagger = Math.max(0, u.stagger - dt * 0.8); u.supp = Math.max(0, Math.min(u.supp || 0, 9) - dt * 0.7);
  if (u.mag <= 0 && u.reloadT <= 0) { u.reloadT = u.cls === 'heavy' ? 4 : 2.4; u.mag = u.wp.mag; }
  const g = u.squad;
  const armed = canShoot(u);
  let t = u.target && u.target.alive ? u.target : null;
  if (!t || Math.random() < 0.04) { t = u.target = pickTarget(u, B.loadR); if (t) u.aimZone = chooseZone(u, t); }
  u.engaged = !!t;
  // движение
  const marching = g && g.phase === 'march';
  if (u.crawl) { u.vel.set(0, 0, 0); u.mv = 0; }
  else if (u.state === 'move' && u.dest) {
    if (u.moveDelay > 0) { u.moveDelay -= dt; u.vel.set(0, 0, 0); u.mv = lerp(u.mv, 0, dt * 4); }
    else {
      const sp = u.speed * (marching ? 1.8 : u.rush ? 1.7 : g && g.phase === 'assault' ? 1.2 : 1) * (u.Z.thighL.int < 0.4 || u.Z.thighR.int < 0.4 ? 0.6 : 1) * (1 - Math.min(0.4, u.stagger));
      moveUnit(u, dt, sp);
      u.mv = lerp(u.mv, Math.min(1.6, sp / 3), dt * 4);
    }
  } else { u.vel.set(0, 0, 0); u.mv = lerp(u.mv, 0, dt * 4); }
  const inCover = !!u.spot && u.state === 'pos';
  u.crouchT = inCover && (u.reloadT > 0 || u.cool > 0.7 || !t) ? 1 : 0;
  u.scan += dt * 0.8;
  if (!t) { u.head = lerp(u.head, Math.sin(u.scan) * 1.0, dt * 3); if (u.state !== 'move') u.aimYaw = u.yaw + u.head * 0.5; else u.aimYaw = u.yaw; u.pitch = lerp(u.pitch, 0, dt * 2); }
  if (!armed) return;
  // подавление тяжёлыми по известным позициям
  if (!t) {
    if (u.cls === 'heavy' && u.state === 'pos' && u.reloadT <= 0 && u.cool <= 0 && g && g.phase !== 'march') {
      const k = [...TK.r.entries()].filter(([e, q]) => e.alive && B.t - q.t < 25 && q.pos.distanceTo(u.pos) < 750)[0];
      if (k) {
        const pt = k[1].pos.clone().add(_v.set(gauss() * 2, 1.3, gauss() * 2));
        u.aimYaw = faceYaw(pt.x - u.pos.x, pt.z - u.pos.z); u.yaw += angDiff(u.aimYaw, u.yaw) * 0.5; u.head = 0;
        u.pitch = Math.atan2(pt.y - (u.pos.y + 1.8), pt.distanceTo(u.pos));
        if (u.burst <= 0) u.burst = Math.round(rnd(8, 14));
        npcFireAt(u, pt, null, 4, S.tracers && Math.random() < 0.5 ? 0x7dff86 : 0);
        u.burst--; u.cool = u.burst > 0 ? 60 / u.wp.rpm : rnd(1.0, 2.0);
      }
    }
    return;
  }
  const tp = aimPointOf(t, u.aimZone, _v3);
  const D = Math.hypot(tp.x - u.pos.x, tp.z - u.pos.z);
  u.aimYaw = faceYaw(tp.x - u.pos.x, tp.z - u.pos.z);
  u.pitch = Math.atan2(tp.y - (u.pos.y + 1.85), D);
  u.head = lerp(u.head, clamp(angDiff(u.aimYaw, u.yaw), -1, 1), dt * 6);
  if (u.state !== 'move') u.yaw += angDiff(u.aimYaw, u.yaw) * Math.min(1, dt * 3);
  if (marching && D > 320) return;
  u.grenT = (u.grenT || 0) - dt;
  if (u.gren > 0 && u.grenT <= 0 && D < 32 && D > 7 && !u.crawl) {
    u.grenT = rnd(4, 8);
    if (Math.random() < 0.75) { const from = u.pos.clone().add(_v.set(0, 2.2, 0)); const to = (t.isPlayer ? PL.pos : t.pos).clone(); to.x += gauss() * 1.2; to.z += gauss() * 1.2; throwGrenade(from, lobVel(from, to, 0.8 + D / 35), 'r', false, u); u.gren--; u.kick = 1; u.cool = 0.8; if (isFriend('h') && u.pos.distanceTo(PL.pos) < 60) { feed('Граната!', 'bad'); vSay('Граната! Ложись!', null, { force: true, rate: 1.35 }); } return; }
  }
  if (u.reloadT > 0 || u.crouch > 0.4) return;
  if (u.cls === 'rocket' && u.rocketCool <= 0 && D < 470 && D > 40 && !u.crawl) { launchAt(u, tp.clone().setY(tp.y - 0.4), D, 0.008); u.rocketCool = rnd(8, 12); return; }
  if (B.scen === 'att' && u.spot && u.state === 'pos' && u.supp > (u.cls === 'heavy' ? 4 : 2.2)) { u.crouchT = 1; return; }
  if (u.cool > 0 || D > (EFF[u.cls] || 650) * (B.scen === 'att' ? 0.75 : 1)) return;
  if (u.state === 'move' && u.cls !== 'assault') return;
  if (u.lockT !== t) { u.lockT = t; u.raim = 0; }
  if (!visibleNow(u, t)) { u.cool = 0.35; u.raim = 0; return; }
  u.raim = (u.raim || 0) + Math.max(dt, 0.033);
  if (u.raim < (t.isPlayer ? (D < 50 ? 0.6 : 0.8) : 0.3)) return;
  if (D < 50 && u.state === 'pos' && !u.crawl && u.cls !== 'heavy' && B.t > (u.strafeT || 0)) {
    u.strafeT = B.t + rnd(3.5, 6.5); const sd = Math.random() < 0.5 ? -1 : 1, ax = -(tp.z - u.pos.z) / D, az = (tp.x - u.pos.x) / D;
    sendTo(u, null, 0, u.pos.clone().add(_v2.set(ax * sd * rnd(6, 11), 0, az * sd * rnd(6, 11))));
  }
  const wp = u.wp;
  if (u.burst <= 0) u.burst = Math.round(rnd(wp.burst[0], wp.burst[1]));
  const moving = u.state === 'move' ? 1.7 : 1;
  const vel = t.isPlayer ? PL.vel : t.vel;
  npcFireAt(u, tp.clone(), vel, wp.spread * (u.gone.has('head') ? 5 : 1) * (1 + D / 650) * moving * (t.isPlayer ? pEvade() : 1) * (D < 50 ? 1.25 : 1), S.tracers && Math.random() < 0.6 ? 0x7dff86 : 0);
  u.burst--;
  u.cool = u.burst > 0 ? 60 / wp.rpm : rnd(wp.pause[0], wp.pause[1]);
}

/* ================= командир роботов: штурмовые группы ================= */
const ROUTES = [
  [[-470, -2150], [-440, -1700], [-430, -1250], [-400, -990], [-380, -820], [-300, -560], [-330, -380], [-230, -250], [-120, -150]],
  [[0, -2150], [40, -1700], [40, -1540], [10, -1150], [-20, -800], [0, -520], [10, -300], [0, -160]],
  [[300, -2150], [0, -1800], [0, -1500], [0, -1200], [0, -900], [0, -600], [0, -400], [150, -230], [90, -150]].map((p, i) => (i >= 1 && i <= 6 ? [SS.gullyX(p[1]), p[1]] : p)),
  [[620, -2100], [460, -1500], [390, -1320], [620, -900], [540, -470], [330, -260], [150, -150]],
];
function groupCenter(g) { const al = g.members.filter((m) => m.alive && !m.crawl); if (!al.length) return null; const c = new V3(); al.forEach((m) => c.add(m.pos)); return c.divideScalar(al.length); }
/* ================= командир людей ================= */
const HROUTES = [
  [[-260, -540], [-240, -420], [-200, -300], [-150, -200], [-110, -140]],
  [[-90, -560], [-80, -420], [-50, -300], [-30, -200], [-15, -140]],
  [[90, -560], [80, -420], [50, -300], [30, -200], [15, -140]],
  [[260, -540], [240, -420], [200, -300], [150, -200], [110, -140]],
];
const TN = (t) => (B.pvp ? (t === 'r' ? 'серых' : 'зелёных') : t === 'r' ? 'роботов' : 'людей');
function computeLoads() {
  B.load = new Map(); B.loadR = new Map();
  for (const u of units) if (u.alive && u.target && u.target.alive) { const L = u.team === 'h' ? B.load : B.loadR; L.set(u.target, (L.get(u.target) || 0) + 1); }
}
function aliveN(team) { let n = 0; for (const u of units) if (u.team === team && u.alive) n++; return n + (PL.alive && PL.team === team ? 1 : 0); }
function brainAttack(team) {
  const foe = enemyTeam(team);
  const defAlive = aliveN(foe), attAlive = aliveN(team);
  const manT = team === 'h' || !!B.pvp;
  const str = team === 'r' && !B.pvp ? 3.2 : 0.75;
  const me = isFriend(team);
  const holdD = team === 'r' && !B.pvp ? [900, 750] : [430, 380];
  const hold = (m) => m.cls === 'scout' || m.cls === 'sniper';
  // люди не идут на убой: при больших потерях отходят перекатами, перегруппировываются и атакуют снова
  B.wd = B.wd || {}; B.wBase = B.wBase || Object.assign({}, B.n0);
  if (!B.match && !B.wd[team] && B.t > 60 && attAlive >= 2 && attAlive < (B.wBase[team] || 0) && attAlive <= Math.ceil((B.wBase[team] || attAlive) * (manT ? 0.5 : 0.65))) {
    const until = B.t + rnd(80, 110); B.wd[team] = { until };
    if (me) cmdSay(manT ? 'Атака захлебнулась! Отходим перекатами — одни прикрывают, другие бегут! Раненых выносить!' : 'Группы отходят на ремонт и перезарядку, прикрывая друг друга'); else feed(manT ? 'Противник отходит перекатами под прикрытием' : 'Роботы отходят на ремонт — у вас есть время', 'me');
    B.wd[team].stage = null;
    const stage = WALL() ? new V3(B.wm[team][0], 0, B.wm[team][1]) : B.scen === 'att' && team === 'h' ? new V3(0, 0, -640) : B.scen === 'att' ? new V3(0, 0, 300) : new V3(0, 0, -900); B.wd[team].stage = stage; if (me && PL.alive && PL.team === team) { const sp = stage.clone(); sp.y = terrainH(sp.x, sp.z); B.obj2 = { pos: sp, text: 'Отход на сборный пункт, кв. ' + grid(sp) }; }
    for (const g of squads) { if (g.team !== team || g.player || g.static) continue; g.phase = 'hold'; g.holdT = until; const cc = groupCenter(g);
      if (cc && manT) { const ks = [...TK[team].values()].filter((q) => B.t - q.t < 30); const ec = ks.length ? ks.reduce((a, q) => a.add(q.pos), new V3()).divideScalar(ks.length) : new V3(0, 0, HILL.cz); const dir = ec.clone().sub(cc).setY(0).normalize(); if (isFinite(dir.x)) for (const o of [-14, 0, 14]) { const sp = cc.clone().addScaledVector(dir, rnd(35, 50)).add(_v2.set(-dir.z * o, 0, dir.x * o)); makeSmoke(new V3(sp.x, terrainH(sp.x, sp.z), sp.z), rnd(14, 18), rnd(60, 80), 6, true); } }
      boundMove(g, stage.clone().add(_v.set(cc ? clamp(cc.x, -300, 300) * 0.6 : gauss() * 60, 0, gauss() * 15)), null); }
  }
  if (B.wd[team] && B.wd[team].stage && !manT) for (const u of units) if (u.team === team && u.alive && u.Z && Math.hypot(u.pos.x - B.wd[team].stage.x, u.pos.z - B.wd[team].stage.z) < 120) for (const z in u.Z) { const Z = u.Z[z]; if (Z.hp > 0) { Z.hp = Math.min(Z.max, Z.hp + Z.max * 0.02); Z.int = Math.min(1, Z.int + 0.02); } }   // ремонт на сборном пункте
  if (B.wd[team] && B.t > B.wd[team].until) { B.wd[team] = null; B.wBase[team] = attAlive; if (me) cmdSay('Перегруппировались. Снова вперёд — перекатами, под дымом!'); else feed('Противник перегруппировался и снова наступает', 'bad'); for (const g of squads) if (g.team === team && !g.player && !g.static) { g.smoked = false; g.phase = 'deploy'; } }
  planTick(team);
  // противник пропал из виду — прочёсывание местности
  B.seenT = B.seenT || {};
  if (!B.seenT[team] || [...TK[team].entries()].some(([e, q]) => B.t - q.t < 40 && (e.isPlayer ? PL.alive : e.alive && !e.crawl))) B.seenT[team] = B.t;
  const hunting = B.t - B.seenT[team] > (B.match ? 15 : 50) && !POINTS();
  if (hunting && !B.match && !B.huntSaid?.[team]) { B.huntSaid = B.huntSaid || {}; B.huntSaid[team] = true; if (me) cmdSay('Противник пропал из виду. Прочесать местность — двойками, прикрывая друг друга!'); else feed(TN(team) === 'роботов' ? 'Роботы прочёсывают местность' : 'Противник прочёсывает местность', 'bad'); }
  if (!hunting && B.huntSaid) B.huntSaid[team] = false;
  for (const g of squads) {
    if (g.team !== team || g.player || g.recon || g.hunter || g.cat || (g.static && !hunting) || g.bm || (g.motor && g.ms !== 'fight') || (g.cveh && !g.cveh.campV.dropped)) continue;
    if (g.planWait) { const al0 = g.members.filter((m) => m.alive && !m.chute); if (g.phase === 'march' || g.phase === 'deploy' || g.phase === 'bound') { const cc = groupCenter(g); if (cc && Math.hypot(cc.x - (g.goal || HILLV).x, cc.z - (g.goal || HILLV).z) < 700) { al0.forEach((m) => { if (m.state === 'move' && !m.orderT) { m.state = 'pos'; m.dest = null; } }); continue; } } }
    if (g.static) { const al2 = g.members.filter((m) => m.alive && !m.crawl && !m.mortar && !m.nest && !m.chute); if (al2.length) huntStep(g, al2, groupCenter(g) || al2[0].pos.clone(), team, foe); continue; }
    if (g.phase === 'hold' && g.holdT) { if (B.t < g.holdT) continue; g.phase = 'bound'; g.holdT = 0; }
    if (g.phase === 'chute') { if (g.members.some((m) => m.alive && m.chute)) continue; g.phase = 'deploy'; if (me) feed(g.name + ': приземлились, к бою!'); }
    const al = g.members.filter((m) => m.alive && !m.crawl && !m.chute && !m.mortar);
    if (!al.length) continue;
    const c = groupCenter(g) || al[0].pos.clone();
    if (hunting && !B.wd[team]) { huntStep(g, al, c, team, foe); continue; }
    if (WALL()) {
      const ks = [...TK[team].values()].filter((q) => B.t - q.t < 25);
      if (ks.length) { const gx = ks.reduce((s, q) => s + q.pos.x, 0) / ks.length, gz = ks.reduce((s, q) => s + q.pos.z, 0) / ks.length; g.goal = new V3(gx, 0, gz); }
      else if (!g.goal) { const en = B.wm[enemyTeam(team)]; g.goal = new V3(en[0], 0, en[1]); }
      g.route = [[g.goal.x, g.goal.z]]; g.wi = 0;
    }
    if (!g.route || !g.route.length) { const q = g.goal || teamMed(foe) || HILLV; g.route = [[q.x, q.z]]; g.wi = 0; }   // группа без маршрута (десант, штабные) — идёт к цели
    if (g.wi > g.route.length && g.phase !== 'march') g.wi = g.route.length - 1;
    if (POINTS() && B.pts) { const pt = pickPoint(g, team, c); if (g.ptN !== pt.n) { g.atPt = null; if (ADVM()) { g.smoked = false; if (g.phase === 'bound') g.phase = 'deploy'; } } g.ptN = pt.n; g.goal = pt.pos; g.route = [[pt.pos.x, pt.pos.z]]; g.wi = 0; }
    if (!WALL() && !B.fallback && B.line && B.line[enemyTeam(team)] === 2 && g.goal !== campLineSpots().center) { g.goal = campLineSpots().center; g.route = [[0, HILL.cz], [g.goal.x, g.goal.z]]; g.wi = c.z > HILL.cz - 30 ? 1 : 0; if (g.phase === 'march') g.phase = 'bound'; }
    if (B.fallback && !WALL() && team !== B.fallTeam && g.goal !== B.fallPt) { g.goal = B.fallPt; g.route = [[0, HILL.cz], [B.fallPt.x, B.fallPt.z]]; g.wi = c.z > HILL.cz - 30 ? 1 : 0; if (g.phase === 'march') g.phase = 'bound'; }
    const goal = g.goal || HILLV;
    const toHill = Math.hypot(c.x - goal.x, c.z - goal.z);
    if (POINTS() && toHill < (ADVM() ? 55 : 40)) {
      if (B.match) { const AV = ADVM(), RR = AV ? rnd(6, 18) : 7; g.atPt = g.ptN; al.forEach((m, i) => { if (m.state === 'move' || Math.hypot(m.pos.x - goal.x, m.pos.z - goal.z) < (AV ? 22 : 13)) return; const a = Math.random() * TAU, tp = goal.clone().add(_v.set(Math.cos(a) * RR, 0, Math.sin(a) * RR)); const sp = nearCover({ pos: tp, team, alive: true }, AV ? 9 : 5); if (sp) sendTo(m, sp, i * 0.2); else sendTo(m, null, i * 0.2, tp); }); continue; }
      if (g.atPt !== g.ptN) { g.atPt = g.ptN; if (g.phase === 'march' || g.phase === 'deploy') g.phase = 'bound';
        al.forEach((m, i) => { const R0 = B.match ? 7 : 13, a = i / Math.max(1, al.length) * TAU + (B.match ? Math.random() : 0), tp = goal.clone().add(_v.set(Math.cos(a) * R0, 0, Math.sin(a) * R0)); const sp = B.match ? nearCover({ pos: tp, team, alive: true }, 5) : spotNear(team, m.pos, tp, -25, 25, tp.x); if (sp) sendTo(m, sp, i * 0.2); else sendTo(m, null, i * 0.2, tp); }); }
      continue;
    }
    if (g.holdLine) {
      if (!g.dug) { g.dug = true; al.forEach((m, i) => { const sp = spotNear(team, m.pos, goal, -40, 45, m.pos.x); if (sp) sendTo(m, sp, i * 0.4); }); }
      const close = units.some((e) => e.team !== team && e.alive && e.pos.distanceTo(c) < 170) || (PL.alive && PL.team !== team && PL.pos.distanceTo(c) < 170);
      if (!close) continue;
    }
    if (g.phase === 'wait') { if (B.t > g.release || attAlive < B.NA * 0.55) { g.phase = 'march'; if (B.wave < 2) { B.wave = 2; feed(me ? 'Второй эшелон выдвигается!' : 'Новая волна ' + TN(team) + ' выходит на рубеж!', me ? 'me' : 'bad'); } } continue; }
    const spotted = al.some((m) => { const k = TK[foe].get(m); return k && B.t - k.t < 6; });
    const sees = [...TK[team].values()].some((q) => B.t - q.t < 8 && q.pos.distanceTo(c) < 900);
    if (g.phase === 'march') {
      if (toHill < 780 || ((spotted || sees) && toHill < 950)) { g.phase = 'deploy'; al.forEach((m) => { m.state = 'pos'; m.dest = null; }); if (me) feed(g.name + ': контакт, развёртываемся'); }
      else {
        const wp = g.route[g.wi];
        if (!wp) { g.phase = 'deploy'; continue; }
        if (Math.hypot(c.x - wp[0], c.z - wp[1]) < 25) g.wi++;
        al.forEach((m, i) => { const o = (i - (al.length - 1) / 2) * 5; m.dest = new V3(wp[0] + o, 0, wp[1] - i * 3); m.state = 'move'; m.moveDelay = 0; m.moveT = 0; if (m.spot) { m.spot.used = null; m.spot = null; } });
      }
      continue;
    }
    if (g.phase === 'deploy') {
      const foeNear = [...TK[team].values()].some((q) => B.t - q.t < 30 && q.pos.distanceTo(c) < 500);
      if (!g.smoked && al.length && foeNear) {
        const dir = new V3(goal.x - c.x, 0, goal.z - c.z).normalize();
        const n = Math.min(2, al.filter((m) => m.smokes > 0).length);
        const sm = al.filter((m) => m.smokes > 0);
        for (let i = 0; i < n; i++) { const at = c.clone().addScaledVector(dir, rnd(70, 120)).add(_v.set(-dir.z * (i - 1) * 26, 0, dir.x * (i - 1) * 26)); throwSmoke(sm[i], at); }
        g.smoked = true;
        if (n && !me && B.side !== team) feed(B.pvp ? 'Противник ставит дымовую завесу!' : team === 'r' ? 'Роботы ставят дымовую завесу!' : 'Люди ставят дымовую завесу!', 'bad');
        if (n && me) feed(g.name + ': ставим дым, вперёд');
      }
      g.phase = 'bound'; g.turn = 0;
    }
    if (g.phase === 'bound') {
      const lossF = 1 - al.length / g.members.length;
      if (lossF >= 0.6 && !g.regrouped && !B.match) { g.phase = 'regroup'; g.regroupT = B.t + rnd(30, 45); g.regrouped = true; const away = c.clone().sub(goal).setY(0).normalize(), back = c.clone().addScaledVector(away, 160); al.forEach((m, i) => { const sp = spotNear(team, m.pos, back, 40, 220, m.pos.x); if (sp) sendTo(m, sp, i * 0.3); }); feed(me ? g.name + ': большие потери, отходим на перегруппировку' : 'Противник отходит на перегруппировку', me ? 'bad' : ''); continue; }
      if (ADVM() && g.advRole) { const tgt = B.match.roster.filter((r) => r.sq === g).length; if (tgt >= 3 && al.length <= Math.floor(tgt * 0.4) && B.t > (g.rgCD || 0) && toHill < 260) { g.phase = 'regroup'; g.regroupT = B.t + 35; g.rgCD = B.t + 80; g.rgTgt = tgt; const away = c.clone().sub(goal).setY(0).normalize(), back = c.clone().addScaledVector(away, 70); al.forEach((m, i) => { const sp = spotNear(team, m.pos, back, 20, 120, m.pos.x); if (sp) sendTo(m, sp, i * 0.3); }); if (me) feed(g.name + ': большие потери, отходим и ждём подкрепление', 'bad'); continue; } }
      const underSmoke = !B.match && STAFF[team] && B.t < (STAFF[team].smokeUntil || 0);
      if (!POINTS() && (toHill < 300 || (underSmoke && toHill < 380)) && (attAlive * str > defAlive || toHill < 200 || underSmoke)) { g.phase = 'assault'; if (me) vSay(manT ? 'Вперёд! Ура-а!' : 'Штурм!', null, { force: true, rate: 1.1 }); if (!B.match && !B.op) feed(me ? g.name + ': штурм!' : (B.pvp ? 'Противник' : team === 'r' ? 'Роботы' : 'Люди') + ' идут на штурм высоты!', me ? 'me' : 'bad'); continue; }
      // огневая группа: встаёт на рубеже ~400 м и подавляет, пока остальные не пойдут на штурм
      if (g.tactic === 'support' && toHill < 440 && !squads.some((o) => o.team === team && o !== g && o.phase === 'assault')) { al.forEach((m) => { m.rush = false; }); continue; }
      smokeScreen(g, al, c, goal, team);
      const rush = ADVM() ? toHill > 190 && B.t - (g.underFire || -99) > 6 && !advContact(c, team, 240) : toHill > 450 || B.t - (g.underFire || -99) < 4 || underSmoke;
      if (rush) {
        const wpn = g.route[Math.min(g.wi, g.route.length - 1)];
        if (Math.hypot(c.x - wpn[0], c.z - wpn[1]) < 90 && g.wi < g.route.length - 1) g.wi++;
        const toward = tacticToward(g, new V3(wpn[0], 0, wpn[1]), toHill, goal);
        al.forEach((m, i) => { if (m.state === 'move' || (hold(m) && toHill < holdD[0])) return; const sp = spotNear(team, m.pos, toward, 80, 170, lerp(m.pos.x, toward.x, 0.6) + (i - 1) * 6); if (sp) sendTo(m, sp, i * 0.2); else { const d = toward.clone().sub(m.pos).setY(0).normalize(); sendTo(m, null, i * 0.2, m.pos.clone().addScaledVector(d, 110).add(_v.set((i - 1) * 6, 0, 0))); } m.rush = true; if (manT) m.run = true; });
        continue;
      }
      al.forEach((m) => { m.rush = false; });
      const moving = al.filter((m) => m.state === 'move').length;
      if (moving <= Math.floor(al.length / 3)) {
        const wpn = g.route[Math.min(g.wi, g.route.length - 1)];
        const toward = tacticToward(g, new V3(wpn[0], 0, wpn[1]), toHill, goal);
        if (Math.hypot(c.x - wpn[0], c.z - wpn[1]) < 70 && g.wi < g.route.length - 1) g.wi++;
        al.forEach((m, i) => { if (i % 2 !== g.turn) m.coverT = B.t + 4; });
        al.filter((m, i) => i % 2 === g.turn).forEach((m, i) => {
          if (m.state === 'move' || hold(m) && toHill < holdD[1]) return;
          const sp = spotNear(team, m.pos, toward, 35, 120, lerp(m.pos.x, toward.x, 0.5));
          if (sp) sendTo(m, sp, i * 0.4);
          else { const d = toward.clone().sub(m.pos).setY(0).normalize(); sendTo(m, null, i * 0.4, m.pos.clone().addScaledVector(d, 60)); }
        });
        g.turn = 1 - g.turn;
      }
    }
    if (g.phase === 'regroup' && (B.t > g.regroupT || (g.rgTgt && al.length >= Math.ceil(g.rgTgt * 0.75)))) { g.rgTgt = 0; g.phase = 'bound'; feed(me ? g.name + ': снова вперёд!' : 'Противник снова наступает', me ? 'me' : 'bad'); }
    if (g.phase === 'assault' && WALL()) { assaultWall(g, al, team, manT); continue; }
    if (g.phase === 'assault' && B.fallback && team !== B.fallTeam) { villageAssault(g, al, team, manT); continue; }
    if (g.phase === 'assault' && !WALL() && B.line && B.line[enemyTeam(team)] === 2) { villageAssault(g, al, team, manT, campLineSpots().spots); continue; }
    if (g.phase === 'assault') {
      const movingN = al.filter((m) => m.state === 'move').length;
      if (manT && movingN) continue;
      g.turn = 1 - (g.turn || 0);
      al.forEach((m, i) => {
        if (m.state === 'move' && m.dest && m.dest.z > HILL.cz - 170) return;
        if (hold(m)) return;
        if (manT) {
          if (i % 2 !== g.turn && al.length > 1) return;
          const s = slots.front.filter((q) => !q.used || q.used.team === team).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0];
          const goal = s ? s.pos : new V3(m.pos.x, 0, HILL.cz - 150);
          const dd = goal.distanceTo(m.pos);
          const p = dd < 45 ? goal.clone().add(_v.set(gauss() * 2, 0, rnd(-1, 4))) : m.pos.clone().lerp(goal, 38 / dd).add(_v.set(gauss() * 3, 0, 0));
          sendTo(m, null, Math.random() * 0.5, p); m.run = true;
          return;
        }
        const s = slots.front.filter((q) => !q.used || q.used.team === team).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0];
        const p = s ? s.pos.clone().add(_v.set(gauss() * 2, 0, rnd(-1, 4))) : new V3(m.pos.x, 0, HILL.cz - 150);
        sendTo(m, null, Math.random() * 0.6, p);
        if (manT) m.run = true;
      });
    }
  }
}
const HILLV = new V3(0, 0, HILL.cz);
const TACT = { front: 'штурм в лоб', flankL: 'обход слева', flankR: 'обход справа', support: 'огневая поддержка' };
function tacticToward(g, toward, dist, goal) {
  if ((g.tactic === 'flankL' || g.tactic === 'flankR') && dist > 300) {
    const s = g.tactic === 'flankL' ? -1 : 1, d = new V3(goal.x - toward.x, 0, goal.z - toward.z); d.normalize();
    // смещаемся поперёк направления на цель
    toward.x = goal.x + d.z * s * 260 - d.x * 120; toward.z = goal.z - d.x * s * 260 - d.z * 120;
  }
  return toward;
}
// дымовой РПГ: гранатомётчик ставит завесу между группой и противником, когда группу прижали
function smokeScreen(g, al, c, goal, team) {
  if (g.smokeRkT && B.t < g.smokeRkT) return;
  if (B.t - (g.underFire || -99) > 3) return;
  const m = al.find((q) => q.smokeRk > 0 && q.state !== 'move'); if (!m) return;
  const d = new V3(goal.x - c.x, 0, goal.z - c.z); const L = d.length(); if (L < 160) return; d.normalize();
  const at = c.clone().addScaledVector(d, Math.min(220, L * 0.45)); at.y = terrainH(at.x, at.z) + 1;
  m.smokeRk--; g.smokeRkT = B.t + 40;
  const org = isBot(m) && m.rig.pod ? m.rig.pod.localToWorld(new V3(0, 0.05, -0.35)) : muzzle(m, new V3());
  const D = org.distanceTo(at), dir = at.clone().sub(org).normalize();
  dir.applyAxisAngle(_v3.set(-dir.z, 0, dir.x).normalize(), HOOK.rocketElev(D));
  launchRocket(org, dir, team, false, m, true);
  if (isFriend(team)) feed(clsName(m.cls) + ': ставлю дым из РПГ!');
}
// стенка на стенку: ближний штурм перебежками на ближайшего противника
function assaultWall(g, al, team, manT) {
  const foes = units.filter((u) => u.team !== team && u.alive); if (PL.alive && PL.team !== team) foes.push(PL);
  if (!foes.length) return;
  if (manT && al.some((m) => m.state === 'move')) return;
  g.turn = 1 - (g.turn || 0);
  al.forEach((m, i) => {
    if (m.state === 'move' || (manT && i % 2 !== g.turn && al.length > 1)) return;
    let t = null, bd = 1e9; for (const f of foes) { const p = f.isPlayer ? PL.pos : f.pos; const d = p.distanceTo(m.pos); if (d < bd) { bd = d; t = p; } }
    if (bd < 22) return;
    const ahead = m.pos.clone().lerp(t, Math.min(0.85, 30 / bd));
    const sp = nearCover({ pos: ahead, team, alive: true }, 22, t) || spotNear(team, m.pos, t, 15, 50, lerp(m.pos.x, t.x, 0.5) + (i - al.length / 2) * 5);
    if (sp) sendTo(m, sp, Math.random() * 0.4); else sendTo(m, null, Math.random() * 0.4, m.pos.clone().lerp(t, Math.min(0.9, 36 / bd)).add(_v.set(gauss() * 3, 0, gauss() * 3)));
    if (manT) m.run = true;
  });
}
// ===== война за точки =====
const PTS_DEF = [['А', -420, -990], ['Б', -160, -985], ['В', 140, -1040], ['Г', -300, -1330], ['Д', 60, -1300], ['Е', 420, -1250]];
const ptsMeshes = [];
const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 6, 6); poleGeo.translate(0, 3, 0);
const flagGeo = new THREE.BoxGeometry(1.6, 1.0, 0.04); flagGeo.translate(0.8, 5.4, 0);
function setupPoints() {
  if (B.match) return;
  ptsMeshes.forEach((m) => scene.remove(m)); ptsMeshes.length = 0; B.pts = null;
  if (!POINTS()) return;
  B.pts = PTS_DEF.map(([n, x, z]) => {
    const p = { n, pos: new V3(x, terrainH(x, z), z), own: null, cap: 0 };
    const gr = new THREE.Group(); gr.position.copy(p.pos);
    gr.add(new THREE.Mesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x555a5e })));
    p.flagM = new THREE.MeshLambertMaterial({ color: 0xbdbdbd, emissive: 0x111111 }); gr.add(new THREE.Mesh(flagGeo, p.flagM));
    scene.add(gr); ptsMeshes.push(gr); return p;
  });
  const n = (t) => units.filter((u) => u.team === t).length + (PL.team === t ? 1 : 0);
  B.tk = { h: 260, r: 260 }; B.tkD = { h: 80 / Math.max(4, n('h')), r: 80 / Math.max(4, n('r')) }; B.tkT = 5; B.waveT = 30; B.waveDead = { h: 0, r: 0 };
}
function pickPoint(g, team, c) {
  if (ADVM()) return advPick(g, team, c);
  let best = B.pts[0], bs = 1e9;
  for (const p of B.pts) {
    const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
    const mine = p.own === team && Math.abs(p.cap) >= 100;
    const threat = units.some((e) => e.alive && e.team !== team && Math.abs(e.pos.x - p.pos.x) < 70 && Math.abs(e.pos.z - p.pos.z) < 70);
    let s = d + (mine ? (threat ? 80 : 850) : 0) + squads.filter((o) => o !== g && o.team === team && o.ptN === p.n).length * 200 - (g.ptN === p.n ? 140 : 0);
    if (s < bs) { bs = s; best = p; }
  }
  return best;
}
function pointsTick(dt) {
  for (const p of B.pts) {
    let nh = 0, nr = 0;
    for (const u of units) if (u.alive && !u.chute && !flying(u.veh) && Math.abs(u.pos.x - p.pos.x) < 25 && Math.abs(u.pos.z - p.pos.z) < 25) { if (u.team === 'h') nh++; else nr++; }
    if (PL.alive && !PL.downed && !plFly() && Math.hypot(PL.pos.x - p.pos.x, PL.pos.z - p.pos.z) < 25) { if (PL.team === 'h') nh++; else nr++; }
    const old = p.own;
    if (nh && !nr) p.cap = Math.min(100, p.cap + dt * 9 * Math.min(3, nh)); else if (nr && !nh) p.cap = Math.max(-100, p.cap - dt * 9 * Math.min(3, nr));
    p.own = p.cap >= 100 ? 'h' : p.cap <= -100 ? 'r' : old === 'h' && p.cap > 0 ? 'h' : old === 'r' && p.cap < 0 ? 'r' : null;
    p.contested = !!(nh && nr);
    if (p.own !== old) {
      if (p.own) { if (isFriend(p.own)) cmdSay('Точка ' + p.n + ' наша!'); else feed('Противник взял точку ' + p.n + '!', 'bad'); }
      else if (old) feed('Точка ' + p.n + ' нейтральна', isFriend(old) ? 'bad' : 'me');
    }
    const k = Math.abs(p.cap) / 100, col = p.cap > 0 ? [0.35, 0.6, 1] : p.cap < 0 ? [1, 0.32, 0.25] : [0.75, 0.75, 0.75];
    p.flagM.color.setRGB(lerp(0.75, col[0], k), lerp(0.75, col[1], k), lerp(0.75, col[2], k));
  }
  B.tkT -= dt;
  if (B.tkT <= 0) { B.tkT = 5; const oh = B.pts.filter((p) => p.own === 'h').length, or = B.pts.filter((p) => p.own === 'r').length; if (oh > or) B.tk.r -= oh - or; else if (or > oh) B.tk.h -= or - oh; }
  for (const u of units) if (!u.alive && !u.tkC) { u.tkC = true; B.tk[u.team] -= B.tkD[u.team]; B.waveDead[u.team]++; }
  B.waveT -= dt;
  if (B.waveT <= 0) { B.waveT = 30; ['h', 'r'].forEach((t) => { const n = Math.min(8, B.waveDead[t]); if (n >= 2 && B.tk[t] > 0) { B.waveDead[t] -= n; reinforce(t, n, 'Свежие силы с базы'); } }); }
}
// ===== перетаскивание раненых =====
function nearDowned() { if (!B.active || !PL.alive || PL.downed || PL.robot) return null; for (const u of units) if (u.team === PL.team && !u.alive && u.down && !u.dead && !u.evac && !u.carrier && Math.hypot(u.pos.x - P.x, u.pos.z - P.z) < 2.2) return u; return null; }
function updateDrag(dt) {
  const u = B.drag; if (!u) return;
  if (!PL.alive || PL.downed || u.alive || u.dead || u.evac) { B.drag = null; HOOK.speedMul = PL.downed ? 0.2 : 1; return; }
  const bx = P.x + Math.sin(P.yaw) * 1.15, bz = P.z + Math.cos(P.yaw) * 1.15;
  u.pos.set(bx, terrainH(bx, bz) + (HOOK.climbY ? climbY(bx, bz) : 0), bz); u.slide.set(0, 0, 0); u.yaw = P.yaw;
  if (u.downT != null) u.downT += dt;   // пока тащат — кровь не уходит
  const cc = ccpFor(PL.team, u.pos); if (cc && Math.hypot(cc.pos.x - u.pos.x, cc.pos.z - u.pos.z) < 6) { evacuate(u, PL); B.drag = null; HOOK.speedMul = 1; return; }
  if ((B.dragS = (B.dragS || 0) + dt) > 0.6 && P.moving > 0.2) { B.dragS = 0; SS.fxPuff(_v.set(bx, u.pos.y + 0.1, bz), 0x8a7a5c, 0.2, 0.6, 1, null, 0.25); }
}

// ===== раненые: кровь, добивание, эвакуация =====
const canRevive = (u, lim) => !u.dead && !u.evac && (u.revives || 0) < 2 && B.t - (u.downT || -99) < (lim || (ADVM() ? 38 : 25));
function ccpFor(team, p) {
  let list;
  if (WALL()) list = [{ pos: new V3(B.wm[team][0], terrainH(B.wm[team][0], B.wm[team][1] + (team === 'h' ? 25 : -25)), B.wm[team][1] + (team === 'h' ? 25 : -25)), name: 'тыл' }];
  else if (team === defTeam()) list = CCP;
  else { const q = B.scen === 'att' ? new V3(0, 0, -630) : EVILL; list = [{ pos: new V3(q.x, terrainH(q.x, q.z), q.z), name: B.scen === 'att' ? 'ЛЗ' : 'тыл' }]; if (B.scen === 'def') list.push({ pos: new V3(0, terrainH(0, -560), -560), name: 'пункт сбора раненых' }); }
  let b = null, bd = 1e9; for (const c of list) { const d = Math.hypot(c.pos.x - p.x, c.pos.z - p.z); if (d < bd) { bd = d; b = c; } } return b;
}
function killDowned(u, how, by) {
  if (u.dead || u.evac || u.alive) return;
  u.dead = true; u.writhe = false; u.stab = false;
  if (u.carrier) { u.carrier.carry = null; u.carrier = null; }
  if (B.drag === u) { B.drag = null; HOOK.speedMul = 1; }
  if (B.kia) B.kia[u.team]++;
  if (isFriend(u.team) && (u.squad === PL.squad || Math.random() < 0.5)) feed(how === 'bleed' ? clsName(u.cls) + ' истёк кровью' : how === 'blast' ? 'Раненого (' + clsName(u.cls) + ') накрыло взрывом' : 'Добили раненого: ' + clsName(u.cls), 'bad');
  else if (by === 'player') feed('Вы добили раненого (' + clsName(u.cls) + ')', 'me');
}
function evacuate(u, by) {
  if (u.dead || u.evac) return;
  u.evac = true; u.stab = true; u.writhe = false;
  if (u.carrier) { u.carrier.carry = null; u.carrier = null; }
  { const cc = ccpFor(u.team, u.pos), n = units.filter((x) => x.evac && x.team === u.team).length, a = n * 1.9, r = 1.6 + (n % 3) * 1.1;
    if (cc) { const x = cc.pos.x + Math.cos(a) * r, z = cc.pos.z + Math.sin(a) * r; u.pos.set(x, terrainH(x, z) + climbY(x, z), z); u.yaw = a; } }
  if (B.evacN) B.evacN[u.team]++;
  if (isFriend(u.team)) feed((by && by.isPlayer ? 'Вы доставили' : clsName(by ? by.cls : 'rifle') + ' доставил') + ' раненого (' + clsName(u.cls) + ') в медпункт — будет жить', 'me');
}
function woundsTick(dt) {
  for (const u of units) {
    if (!u.down || u.alive || u.dead || u.evac || isBot(u)) continue;
    if (u.carrier) { u.downT += dt; continue; }
    // жгут: почти половина раненых сама останавливает кровь — у товарищей есть время донести их до медпункта
    if (u.tqT && !u.stab && !B.match && B.t > u.tqT) { u.tqT = 0; u.stab = true; if (isFriend(u.team) && (u.squad === PL.squad || Math.random() < 0.25)) feed(clsName(u.cls) + ': наложил жгут, держусь — вынесите!', 'me'); }
    if (B.t - u.downT > (u.stab ? 150 : ADVM() ? 40 : 25)) killDowned(u, 'bleed');
  }
}
// бойцы сами выносят раненых, которых уже не поднять, — если рядом нет боя
// эвакуация на технике («Наступление»): свободная машина с водителем-ИИ подбирает раненых и везёт на базу (медпункт)
function casevacTick() {
  for (const v of VEH) {
    if (v.K.air) continue;
    if (!v.alive || !v.crew.drive || v.crew.drive === PL || !v.crew.drive.alive || (B.veh && B.veh.v === v && B.veh.seat === 'drive')) { if (v.cas) { v.cas.vcas = null; v.cas = null; } continue; }
    const base = baseV(v.team), aboard = units.filter((u) => u.vcasIn === v);
    const dB = Math.hypot(v.pos.x - base.x, v.pos.z - base.z);   // застряли на подъезде к базе — санитары принимают раненых там, где встали
    if (aboard.length && Math.abs(v.sp) < 2 && (dB < 60 || (dB < 200 && B.t - (v.casT || B.t) > 45))) {
      aboard.forEach((u, i) => { u.vcasIn = null; u.evac = false; const a = i * 1.3, x = base.x + 6 + Math.cos(a) * 2.5, z = base.z + Math.sin(a) * 2.5; u.pos.set(x, terrainH(x, z), z); reviveUnit(u, 55, { cls: 'medic' }); u.revives = 0; });
      v.casRet = false; if (B.evacN) B.evacN[v.team] += aboard.length;
      if (isFriend(v.team)) feed(v.K.name + ': доставили раненых на базу (' + aboard.length + ') — перевязаны, возвращаются в строй', 'me');
    }
    if (v.cas) {
      const d = v.cas;
      if (d.alive || d.dead || d.evac || d.carrier || !d.down) { d.vcas = null; v.cas = null; continue; }
      if (Math.hypot(d.pos.x - v.pos.x, d.pos.z - v.pos.z) < 8 && Math.abs(v.sp) < 1.5) {
        d.vcas = null; v.cas = null; d.evac = true; d.stab = true; d.writhe = false; d.vcasIn = v; v.casRet = true; v.casT = B.t; v.ai.t = 0;
        if (isFriend(v.team)) feed(v.K.name + ': раненый (' + clsName(d.cls) + ') на борту, везём в тыл', 'me');
      }
      continue;
    }
    if (v.cmd || v.casRet || v.mode === 'ride' || v.mode === 'rtb' || v.mode === 'wait' || v.pass.length >= v.K.cap || aboard.length >= 3 || v.hp < v.K.hp * 0.4) continue;
    let best = null, bd = v.kind === 'tigr' ? 260 : 200;
    for (const d of units) {
      if (d.team !== v.team || !d.down || d.alive || d.dead || d.evac || d.carrier || d.vcas || B.drag === d || isBot(d)) continue;
      if (B.t - d.downT < 4) continue;
      const dd = Math.hypot(d.pos.x - v.pos.x, d.pos.z - v.pos.z); if (dd < bd) { bd = dd; best = d; }
    }
    if (best) { v.cas = best; best.vcas = v; best.stab = true; v.ai.t = 0; v.ai.arr = false; if (isFriend(v.team) && Math.random() < 0.6) feed(v.K.name + ': выдвигаемся за раненым, ' + Math.round(bd) + ' м', 'me'); }
  }
  for (const u of units) if (u.vcasIn) { const v = u.vcasIn; if (!v.alive || !VEH.includes(v)) { u.vcasIn = null; u.evac = false; u.dead = true; } else u.pos.copy(v.pos); }
}
function carryTick() {
  rescueTick();
  if (ADVM()) { casevacTick(); return; }
  for (const d of units) {
    if (!d.down || d.alive || d.dead || d.evac || d.carrier || B.drag === d || isBot(d)) continue;
    if (B.t - d.downT < 3 || threatNear(d, 160)) continue;
    const medic = units.some((m) => m.alive && m.team === d.team && m.cls === 'medic' && m.kits > 0 && m.pos.distanceTo(d.pos) < 90);
    if (!d.stab && canRevive(d) && medic) continue;
    { const cc = ccpFor(d.team, d.pos); if (!cc || Math.hypot(cc.pos.x - d.pos.x, cc.pos.z - d.pos.z) > 450) continue; }
    if (units.some((m) => m.carry && m.squad === d.squad)) continue;
    let best = null, bd = 40;
    for (const h of units) {
      if (!h.alive || h.team !== d.team || isBot(h) || h.veh || h.toVeh || h.carry || B.t < (h.noCarryT || 0) || h.patient || h.nest || h.mortar || h.chute || h.state === 'camp' || (h.orderT && B.t < h.orderT) || h.supp > 1.5) continue;
      if (h.squad && h.squad.player) continue;
      const dd = h.pos.distanceTo(d.pos); if (dd >= bd) continue;
      if ([...TK[h.team].values()].some((q) => B.t - q.t < 8 && q.pos.distanceTo(h.pos) < 70)) continue;
      best = h; bd = dd;
    }
    if (!best) continue;
    best.carry = d; d.carrier = best; if (best.spot) { best.spot.used = null; best.spot = null; } best.state = 'carry'; best.target = null;
    if (isFriend(d.team) && (d.squad === PL.squad || Math.random() < 0.35)) feed(clsName(best.cls) + ' тащит раненого (' + clsName(d.cls) + ') в медпункт', 'me');
  }
}
function carryStep(u, dt) {
  const b = u.carry;
  if (!b || b.dead || b.alive || b.evac) { u.carry = null; if (b) b.carrier = null; u.state = 'pos'; return; }
  // нет продвижения 12 с (сел в машину, упёрся в препятствие) — отпустить раненого, пусть возьмёт другой
  if (u.cyB !== b || !u.cyP || u.pos.distanceTo(u.cyP) > 1.5) { u.cyB = b; u.cyP = u.pos.clone(); u.cyT = B.t; }
  if (u.veh || B.t - u.cyT > 12) { u.carry = null; b.carrier = null; b.carryTo = null; u.cyB = null; u.noCarryT = B.t + 40; u.state = 'pos'; u.orderT = 0; return; }
  if (u.pos.distanceTo(b.pos) > 2.5) { u.dest = b.pos.clone(); u.crouchT = 0.3; moveUnit(u, dt, u.speed); u.mv = lerp(u.mv, 1, dt * 5); return; }
  if (b.carryTo) {
    if (Math.hypot(b.carryTo.x - u.pos.x, b.carryTo.z - u.pos.z) < 2.2 || B.t - (b.carryT0 || B.t) > 40) { b.carryTo = null; b.sheltered = true; u.carry = null; b.carrier = null; u.state = 'pos'; u.orderT = 0; if (isFriend(u.team) && (u.squad === PL.squad || Math.random() < 0.4)) feed(clsName(u.cls) + ': раненый в укрытии — санитара!', 'me'); return; }
    u.dest = b.carryTo.clone(); u.crouchT = 0.5;
    moveUnit(u, dt, u.speed * 0.8); u.state = 'carry'; u.mv = lerp(u.mv, 0.7, dt * 5);
    const bx0 = u.pos.x + Math.sin(u.yaw) * 1.15, bz0 = u.pos.z + Math.cos(u.yaw) * 1.15;
    b.pos.set(bx0, terrainH(bx0, bz0) + climbY(bx0, bz0), bz0); b.slide.set(0, 0, 0); b.yaw = u.yaw; return;
  }
  const cc = ccpFor(u.team, u.pos); if (!cc) { u.carry = null; b.carrier = null; return; }
  if (Math.hypot(cc.pos.x - u.pos.x, cc.pos.z - u.pos.z) < 5) { evacuate(b, u); u.state = 'pos'; return; }
  u.dest = cc.pos.clone(); u.crouchT = 0.2;
  moveUnit(u, dt, u.speed * 0.7); u.state = 'carry'; u.mv = lerp(u.mv, 0.55, dt * 5);
  const bx = u.pos.x + Math.sin(u.yaw) * 1.15, bz = u.pos.z + Math.cos(u.yaw) * 1.15;
  b.pos.set(bx, terrainH(bx, bz) + climbY(bx, bz), bz); b.slide.set(0, 0, 0); b.yaw = u.yaw;
}
// противник добивает раненых, если рядом нет живой цели
function finishTick() {
  for (const s of units) {
    if (!s.alive || s.chute || s.nest || s.mortar || s.carry || s.patient || s.reloadT > 0 || s.mag <= 0 || (s.target && s.target.alive) || s.state === 'camp' || !s.wp || s.wp.type === 'rocket') continue;
    if (Math.random() > (isBot(s) ? 0.3 : 0.12)) continue;
    let d = null, bd = 45;
    for (const v of units) { if (v.alive || !v.down || v.pilot || v.dead || v.evac || v.team === s.team || B.t - v.downT < 2) continue; const dd = v.pos.distanceTo(s.pos); if (dd < bd) { bd = dd; d = v; } }
    if (!d) continue;
    const eye = eyeOf(s, new V3()), tp = _v3.set(d.pos.x, d.pos.y + 0.25, d.pos.z);
    if (!los(eye, tp)) continue;
    s.yaw = s.aimYaw = faceYaw(tp.x - s.pos.x, tp.z - s.pos.z);
    const n = isBot(s) ? 3 : 2; B.finishing = true; for (let i = 0; i < n; i++) npcFireAt(s, tp.clone(), null, 3, i === 0); B.finishing = false;
  }
}
// ===== отход: высота потеряна — бой продолжается у деревни =====
function retreatTo(team, why, byPlayer) {
  if (B.fallback || WALL()) return;
  B.fallback = true; B.fallT = B.t; B.fallTeam = team; B.fallPt = VILL.clone(); B.fallPt.y = terrainH(B.fallPt.x, B.fallPt.z);   // тыл обороны всегда на юге, за высотой
  const spots = POI.vil.spots;
  const me = isFriend(team);
  if (me && PL.squad && PL.squad.team === team) { PL.squad.order = 'follow'; PL.squad.members.forEach((m) => { m.orderT = 0; }); }
  if (me) { cmdSay((byPlayer ? '' : why + '! ') + 'Всем отход в деревню мелкими группами — по двое, прикрывая друг друга! Раненых — в медпункт'); const ns = spots.slice().sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0]; B.pslot = { pos: (ns ? ns.pos : B.fallPt).clone(), text: 'Отход в деревню, занять оборону' }; if (PL.team === team) B.obj2 = { pos: B.pslot.pos.clone(), text: B.pslot.text + ', кв. ' + grid(B.pslot.pos) }; }
  else feed('Противник оставляет ' + (team === 'r' && !B.pvp ? 'высоту' : 'позиции') + ' и отходит к деревне', 'me');
  for (const sq of squads) {
    if (sq.team !== team || sq.player) continue;
    sq.order = 'village'; sq.phase = 'hold';
    sq.members.forEach((m) => { if (!m.alive) return; if (m.nest) { m.nest.crew = m.nest.crew.filter((c) => c !== m); m.nest = null; } if (m.mortar) { m.mortar.crew = m.mortar.crew.filter((c) => c !== m); m.mortar = null; } m.mortarU = false; if (m.state === 'camp') m.state = 'pos'; });
    boundMove(sq, B.fallPt.clone().add(_v.set(gauss() * 20, 0, -25 + gauss() * 8)), spots);
  }
}
// ===== эвакуация: за деревней на юге — транспорт; ждёт 2,5 минуты, увозит всех, кто дошёл =====
const EVAC = new V3(-30, 0, 470);
function evacStart(DT) {
  B.defWithdraw = true; B.rallyT = 0;
  const pos = EVAC.clone(); pos.y = terrainH(pos.x, pos.z);
  const vs = [];
  for (const [k, sd] of [['btr', -9], ['btr', 9], ['tigr', 0]]) { const v = vehNear(k, DT, pos.clone().add(_v.set(sd, 0, k === 'tigr' ? 14 : 0)), 0, 0); if (v) { vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun'); v.evacV = true; vs.push(v); } }
  B.evac = { pos, until: B.t + 150, vs, n: 0, warn: false };
  if (isFriend(DT)) cmdSay('Деревню не удержать! Отход к зоне эвакуации на юге — транспорт ждёт 2,5 минуты. Отходим перекатами, раненых — с собой!');
  else feed('Противник бросает деревню и отходит к своему транспорту на юге', 'me');
  for (const sq of squads) {
    if (sq.team !== DT || sq.player) continue; sq.order = 'rally';
    sq.members.forEach((m) => { if (m.nest) { m.nest.crew = m.nest.crew.filter((c) => c !== m); m.nest = null; } if (m.mortar) { m.mortar.crew = m.mortar.crew.filter((c) => c !== m); m.mortar = null; } m.mortarU = false; });
    boundMove(sq, pos.clone().add(_v.set(gauss() * 12, 0, -10 + gauss() * 6)), null);
  }
  if (PL.team === DT && PL.alive) { B.pslot = { pos: pos.clone(), text: 'ЭВАКУАЦИЯ: садитесь в транспорт на юге' }; B.obj2 = { pos: pos.clone(), text: B.pslot.text }; B.mark = { pos: pos.clone(), name: 'Эвакуация', t: B.t + 150 }; }
}
function evacTick(DT, AT) {
  const E = B.evac; if (B.t < (E.nt || 0)) return; E.nt = B.t + 1;
  const vs = E.vs.filter((v) => v.alive), room = () => vs.find((v) => v.pass.length < v.K.cap);
  // дошедшие до зоны садятся в машины
  for (const u of units) {
    if (u.team !== DT || !u.alive || u.down || u.veh || u.carry || Math.hypot(u.pos.x - E.pos.x, u.pos.z - E.pos.z) > 24) continue;
    const v = room(); if (v && vehBoard(v, u, 'pass')) E.n++;
  }
  const plIn = B.veh && vs.includes(B.veh.v), me = PL.team === DT;
  // отставшие (снайперы, расчёты без отделения, отделение игрока, когда он уже в машине) — тоже к транспорту
  if (B.t > (E.sweepT || 0)) { E.sweepT = B.t + 6;
    for (const u of units) {
      if (u.team !== DT || !u.alive || u.down || u.veh || u.carry) continue;
      const d = Math.hypot(u.pos.x - E.pos.x, u.pos.z - E.pos.z); if (d < 20 || d > 900) continue;
      const sq = u.squad; if (sq && !sq.player && sq.bm) continue; if (sq && sq.player && PL.alive && !plIn) continue;
      if (u.dest && Math.hypot(u.dest.x - E.pos.x, u.dest.z - E.pos.z) < 30 && u.state === 'move') continue;
      if (u.nest) { u.nest.crew = u.nest.crew.filter((c) => c !== u); u.nest = null; }
      if (u.mortar) { u.mortar.crew = u.mortar.crew.filter((c) => c !== u); u.mortar = null; } u.mortarU = false;
      sendTo(u, null, Math.random() * 2, E.pos.clone().add(_v.set(gauss() * 8, 0, gauss() * 8)), true);
    }
  }
  const left = units.filter((u) => u.team === DT && u.alive && !u.down && !u.veh && Math.hypot(u.pos.x - E.pos.x, u.pos.z - E.pos.z) < 400).length;
  if (me && PL.alive && !plIn && Math.hypot(PL.pos.x - E.pos.x, PL.pos.z - E.pos.z) < 30 && !E.hint) { E.hint = true; feed('Вы в зоне эвакуации: садитесь в БТР («ИСПОЛЬЗОВАТЬ» у машины)', 'me'); }
  if (!E.warn && E.until - B.t < 30) { E.warn = true; if (me) cmdSay('Транспорт уходит через 30 секунд!'); }
  const plDone = !me || plIn || !PL.alive;
  if (!vs.length || (plDone && left === 0) || B.t > E.until) {
    const aboard = vs.reduce((a, v) => a + v.pass.length + (v.crew.gun && v.crew.gun !== PL ? 1 : 0) + (v.crew.drive && v.crew.drive !== PL ? 1 : 0), 0) + (plIn ? 1 : 0);
    B.evac = null; B.evacDone = true;
    if (DT === B.side) {
      if (me && PL.alive && !plIn) endBattle(false, 'Транспорт ушёл без вас — вы отрезаны', true);
      else { endBattle(false, 'Организованный отход', true); $('endE').textContent = 'Отход выполнен'; $('endT').textContent = 'Эвакуировано: ' + aboard + ' (ничья)'; }
    } else endBattle(true, 'Противник отошёл', true);
  }
}
function villageAssault(g, al, team, manT, spotsIn) {
  const sp = spotsIn || POI.vil.spots;
  g.turn = 1 - (g.turn || 0);
  // рубеж большой (лагерь, мельница, лесополоса): идём к укрытиям, у которых держится противник, а не к ближайшему пустому
  const foes = units.filter((u) => u.team !== team && u.alive && !u.down && !u.surrendered && !u.recon && !u.veh).map((u) => u.pos); if (PL.alive && PL.team !== team) foes.push(PL.pos);
  const near = (p, r) => foes.some((f) => Math.abs(f.x - p.x) < r && Math.abs(f.z - p.z) < r);
  const hot = sp.filter((q) => near(q.pos, 45));
  al.forEach((m, i) => {
    if (m.state === 'move' || (al.length > 1 && i % 2 !== g.turn)) return;
    const pool = hot.length ? hot : sp, s = pool.reduce((a, q) => (q.pos.distanceTo(m.pos) < a.pos.distanceTo(m.pos) ? q : a), pool[0]);
    let goal = s ? s.pos : B.fallPt;
    if (!hot.length && foes.length) goal = foes.reduce((a, f) => (f.distanceTo(m.pos) < a.distanceTo(m.pos) ? f : a));
    const dd = goal.distanceTo(m.pos);
    const p = dd < 40 ? goal.clone().add(_v.set(gauss() * 3, 0, gauss() * 3)) : m.pos.clone().lerp(goal, 35 / dd).add(_v.set(gauss() * 4, 0, 0));
    sendTo(m, null, Math.random() * 0.6, p); if (manT) m.run = true;
  });
}
// ===== приказы: кто → куда (позиции на карте или лазерная указка) =====
const LZR = (function () {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x55ff6a, transparent: true, opacity: 0.9, toneMapped: false })); l.frustumCulled = false; l.visible = false; scene.add(l);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0x6aff80, toneMapped: false })); dot.visible = false; scene.add(dot); l.userData.dot = dot; return l;
})();
function laserPoint() {
  const dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion), p = camera.position.clone();
  let t = 1;
  while (t < 1600) { const s = 0.5 + t * 0.012; t += s; const x = p.x + dir.x * t, y = p.y + dir.y * t, z = p.z + dir.z * t; if (y < terrainH(x, z) + elevY(x, z)) return new V3(x, terrainH(x, z) + elevY(x, z), z); }
  return null;
}
function showLaser(pt) {
  const a = LZR.geometry.attributes.position, o = camera.position.clone().add(_v.set(0, -0.12, 0)).addScaledVector(new V3(1, 0, 0).applyQuaternion(camera.quaternion), 0.1);
  a.setXYZ(0, o.x, o.y, o.z); a.setXYZ(1, pt.x, pt.y + 0.05, pt.z); a.needsUpdate = true; LZR.visible = true;
  const dot = LZR.userData.dot; dot.position.copy(pt); dot.scale.setScalar(Math.max(0.08, pt.distanceTo(camera.position) * 0.004)); dot.visible = true;
  clearTimeout(LZR.userData.t); LZR.userData.t = setTimeout(() => { LZR.visible = false; dot.visible = false; }, 2500);
  const AC = SS.getAC(); if (AC) SS.tone(AC.currentTime, 1800, 0.06, 0.06, 'square');
}
const WHO = { trio: 'Тройка', squad: 'Отделение', mg: 'Пулемётчик', sniper: 'Снайпер', rpg: 'Гранатомётчик', medic: 'Санитар' };
function orderUnits(who) {
  const me = B.side, ok = (u) => u.alive && u.team === me && !isBot(u) && !u.nest && !u.mortar && !u.carry && !u.patient && !u.chute;
  if (who === 'trio') return PL.squad ? PL.squad.members.filter(ok) : [];
  if (who === 'squad') { let b = null, bd = 1e9; for (const q of squads) { if (q.team !== me || q.player || q.static) continue; const c = groupCenter(q); if (!c) continue; const d = c.distanceTo(PL.pos); if (d < bd) { bd = d; b = q; } } if (b) { b.order = 'hold'; return b.members.filter(ok); } return []; }
  const c = units.filter((u) => ok(u) && u.cls === who).sort((a, b) => (a.squad === PL.squad ? -50 : 0) + a.pos.distanceTo(PL.pos) - ((b.squad === PL.squad ? -50 : 0) + b.pos.distanceTo(PL.pos)))[0];
  return c ? [c] : [];
}
function orderTo(where) {
  const who = B.who || 'trio', list = orderUnits(who);
  if (!list.length) { feed(WHO[who] + ': некому выполнять — рядом никого', 'bad'); return; }
  let spots, name, center;
  if (where === 'laser') {
    const pt = laserPoint(); if (!pt) { feed('Указка: наведите прицел на землю'); return; }
    if (pt.distanceTo(PL.pos) > 600) { showLaser(pt); feed('Указка: ' + Math.round(pt.distanceTo(PL.pos)) + ' м — слишком далеко, укажите ближе 600 м', 'bad'); return; }
    showLaser(pt); name = 'точка ' + Math.round(pt.distanceTo(PL.pos)) + ' м'; center = pt;
    spots = []; const near = [...covers.flatMap((cv) => (cv.c.distanceTo(pt) < 30 ? cv.pts[B.side === 'h' ? 'h' : 'r'] : [])), ...slots.front, ...slots.rear, ...forestSpots, ...Object.values(POI).flatMap((p) => p.spots)].filter((s) => s.pos.distanceTo(pt) < 14);
    spots = near.length >= list.length ? near : near.concat(list.map((u, i) => ({ pos: pt.clone().add(new V3(Math.cos(i * 2.1) * (1.5 + i), 0, Math.sin(i * 2.1) * (1.5 + i))).setY(terrainH(pt.x, pt.z)), used: null, tmp: true })));
  } else if (where === 'front' || where === 'rear') { spots = slots[where]; name = where === 'front' ? 'передняя траншея' : 'задняя траншея'; }
  else { const p = POI[where]; if (!p) return; spots = p.spots; name = p.name.toLowerCase(); }
  if (!center) center = spots.reduce((a, s) => a.add(s.pos), new V3()).divideScalar(Math.max(1, spots.length));
  list.forEach((u, i) => {
    const s = spots.filter((q) => !q.used || q.used === u).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0];
    if (s) sendTo(u, s.tmp ? null : s, i * 0.5, s.tmp ? s.pos : null, true); else sendTo(u, null, i * 0.5, center.clone().add(_v.set(gauss() * 3, 0, gauss() * 3)), true);
    u.orderT = B.t + 600; u.run = u.pos.distanceTo(center) > 40; u.target = u.target && u.target.alive ? u.target : null;
  });
  if (who === 'trio' && PL.squad) PL.squad.order = 'hold';
  B.mark = { pos: center.clone().setY(terrainH(center.x, center.z) + (where === 'mill' ? 7.4 : 0)), name: WHO[who] + ' → ' + name, t: B.t + 25 };
  feed('Вы: ' + WHO[who].toLowerCase() + ' — ' + name + '! · ' + WHO[who] + ': принял, выдвигаюсь', 'me');
}
// ===== оружейка в лагере =====
function nearArmory() { return B.active && PL.alive && !PL.robot && ARMORY && !WALL() && PL.team === 'h' && Math.hypot(ARMORY.x - P.x, ARMORY.z - P.z) < 3 ? ARMORY : null; }
function useArmory() {
  RIFLES.forEach((r, i) => { if (!r.mounted && r.org !== 'BOT' && r.type !== 'mortar' && !B.loadout.includes(i)) B.loadout.push(i); });
  resupply(); feed('Оружейка: берите любое оружие (кнопка оружия), магазины пополнены', 'me');
  if (SS.toggleWeaponList) SS.toggleWeaponList();
}
// ===== продолжить бой за другого бойца =====
function takeCandidate() {
  return units.filter((u) => u.alive && u.team === B.side && u.man && !u.nest && !u.mortar && !u.chute && !u.carry && u.state !== 'camp')
    .sort((a, b) => (a.squad === PL.squad ? -80 : 0) + a.pos.distanceTo(PL.pos) - ((b.squad === PL.squad ? -80 : 0) + b.pos.distanceTo(PL.pos)))[0] || null;
}
function takeOver() {
  const c = takeCandidate(); if (!c) return;
  const i = units.indexOf(c); if (i >= 0) units.splice(i, 1);
  if (c.spot) { c.spot.used = null; c.spot = null; }
  if (c.squad) { c.squad.members = c.squad.members.filter((m) => m !== c); if (!c.squad.player && PL.squad !== c.squad) { c.squad.player = true; c.squad.order = 'follow'; } PL.squad = c.squad; }
  P.x = c.pos.x; P.z = c.pos.z; P.yaw = c.yaw; P.pitch = 0; P.stance = 0; P.eye = 1.62;
  PL.alive = true; PL.downed = false; PL.hp = Math.max(30, c.hp); PL.revives = c.revives || 0; HOOK.dead = false; HOOK.speedMul = 1; HOOK.camRoll = 0; HOOK.camDY = 0;
  B.spect = false; B.diedShown = false; B.deadT = 0; $('endScr').hidden = true;
  { const R = ROLES_H[c.cls === 'hmg' ? 'mg' : c.cls] || ROLES_H.rifle; const keep = B.loadout.slice(); B.loadout = []; R.w.forEach((id) => { const k = WIDX(id); if (k >= 0) B.loadout.push(k); }); keep.forEach((k) => { if (!B.loadout.includes(k)) B.loadout.push(k); }); if (R.kits > PL.kit) PL.kit = R.kits; SS.selectRifle(B.loadout[0]); }
  resupply(); SS.setAim('hip');
  feed('Вы продолжаете бой за бойца: ' + clsName(c.cls) + (c.squad ? ' (' + c.squad.name + ')' : ''), 'me');
}
{ const tk = $('endTake'); if (tk) tk.addEventListener('click', takeOver); }

// ===== перекаты: половина группы прикрывает огнём, половина перебегает к укрытию =====
function boundMove(g, dest, spots) {
  g.bm = { dest: dest.clone(), spots, turn: 0, legT: B.t, started: false };
  g.members.forEach((m) => { if (m.alive) { m.orderT = B.t + 30; m.coverT = 0; } });
}
function boundTick() {
  for (const g of squads) {
    const bm = g.bm; if (!bm) continue;
    const al = g.members.filter((m) => m.alive && !m.crawl && !m.chute && !m.nest && !m.mortar && !m.carry && !m.patient);
    if (!al.length) { g.bm = null; continue; }
    const c = al.reduce((a, m) => a.add(m.pos), new V3()).divideScalar(al.length);
    if (Math.hypot(c.x - bm.dest.x, c.z - bm.dest.z) < 40 || B.t - bm.legT > 240) {
      al.forEach((m, i) => { const sp = bm.spots ? bm.spots.filter((s) => !s.used).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0] : null; sendTo(m, sp || null, i * 0.3, sp ? null : bm.dest.clone().add(_v.set(gauss() * 8, 0, gauss() * 8)), true); m.orderT = B.t + 8; m.coverT = 0; });
      g.bm = null; continue;
    }
    const half = (m, i) => (al.length < 2 ? 0 : i % 2);
    const movers = al.filter((m, i) => half(m, i) === bm.turn), cover = al.filter((m, i) => half(m, i) !== bm.turn);
    cover.forEach((m) => { m.coverT = B.t + 3; m.orderT = Math.max(m.orderT || 0, B.t + 3); });
    const busy = movers.some((m) => m.state === 'move');
    if (bm.started && busy && B.t - bm.legT < 25) continue;
    // следующий бросок: эта половина бежит, другая прикрывает
    if (bm.started) { bm.turn = al.length < 2 ? 0 : 1 - bm.turn; }
    bm.started = true; bm.legT = B.t;
    const run = al.filter((m, i) => half(m, i) === bm.turn);
    run.forEach((m, i) => {
      m.coverT = 0;
      const d = Math.hypot(bm.dest.x - m.pos.x, bm.dest.z - m.pos.z);
      let sp = d > 90 ? spotNear(m.team, m.pos, bm.dest, 35, 85, lerp(m.pos.x, bm.dest.x, 0.4) + (i - 1) * 6) : null;
      const p = sp ? null : (d > 90 ? m.pos.clone().lerp(bm.dest, 70 / d) : bm.dest.clone()).add(_v.set(gauss() * 4, 0, gauss() * 4));
      sendTo(m, sp, i * 0.35, p, true); m.run = true; m.orderT = B.t + 30;
    });
    if (isFriend(g.team) && PL.alive && c.distanceTo(PL.pos) < 160 && Math.random() < 0.35) feed(g.name + ': ' + pickR(['перебежка, прикрываю!', 'пошли — прикрываю!', 'бегу, держи их!']));
  }
}
function huntStep(g, al, c, team, foe) {
  if (g.huntT && B.t < g.huntT && al.some((m) => m.state === 'move')) return;
  g.huntT = B.t + 18;
  const en = units.filter((u) => u.team === foe && u.alive); if (PL.alive && PL.team === foe) en.push(PL);
  if (!en.length) return;
  const tg = en.reduce((a, u) => ((u.isPlayer ? PL.pos : u.pos).distanceTo(c) < (a.isPlayer ? PL.pos : a.pos).distanceTo(c) ? u : a), en[0]);
  const tp = (tg.isPlayer ? PL.pos : tg.pos), d = tp.distanceTo(c);
  const goal = d > 120 ? c.clone().lerp(tp, 90 / d) : tp.clone().add(_v.set(gauss() * 20, 0, gauss() * 20));
  g.turn = 1 - (g.turn || 0);
  al.forEach((m, i) => { if (i % 2 === g.turn || al.length < 2) { const sp = spotNear(team, m.pos, goal, 20, 90, goal.x + (i - 1) * 8); sendTo(m, sp, i * 0.4, sp ? null : goal.clone().add(_v.set((i - 1) * 7, 0, gauss() * 5))); m.run = d > 200; } else m.coverT = B.t + 6; });
}
// ===== сдача: люди без шансов сдаются (роботы — никогда) =====
function surrenderCheck(dt) {
  if (B.pts) return false;
  for (const t of ['h', 'r']) {
    if (t === B.side && PL.alive) continue;          // пока игрок в строю — сдаваться решает он
    if (t === 'r' && !B.pvp) continue;               // роботы не сдаются
    const mine = units.filter((u) => u.team === t && u.alive && !u.crawl).length, foe = units.filter((u) => u.team !== t && u.alive).length + (PL.alive ? 1 : 0);
    const n0 = (B.n0 && B.n0[t]) || 1;
    if (B.t > 120 && mine > 0 && mine <= Math.max(3, Math.round(n0 * 0.16)) && foe >= mine * 4 && (B.t - ((B.dmgT && B.dmgT[t]) || -99) < 40 || foe >= mine * 6)) {
      B.surT = (B.surT || 0) + dt;
      if (B.surT > 12) { units.forEach((u) => { if (u.team === t && u.alive) { u.surrendered = true; u.target = null; } }); endBattle(B.side !== t, t === B.side ? 'Остатки взвода сдались' : 'Противник сдался', true); return true; }
    } else B.surT = Math.max(0, (B.surT || 0) - dt * 0.5);
  }
  return false;
}
HOOK.surrender = function () {
  if (!B.active || B.over) return;
  if (!B.surAsk || B.t - B.surAsk > 4) { B.surAsk = B.t; feed('Сдаться? Нажмите «СДАТЬСЯ» ещё раз в течение 4 секунд', 'bad'); return; }
  endBattle(false, 'Вы сдались', true);
};

// ===== инстинкт самосохранения и взаимовыручка =====
function threatNear(u, r) {
  let best = null, bd = r;
  for (const q of TK[u.team].values()) { if (B.t - q.t > 15) continue; const d = q.pos.distanceTo(u.pos); if (d < bd) { bd = d; best = q.pos; } }
  if (u.fear && B.t - (u.fearT || -99) < 8 && u.fear.distanceTo(u.pos) < r && (!best || u.fear.distanceTo(u.pos) < bd)) best = u.fear;
  return best;
}
function sheltered(p) {
  if (inTrench(p)) return true;
  for (const cv of covers) { if (Math.abs(cv.c.x - p.x) > 8 || Math.abs(cv.c.z - p.z) > 8) continue; const lx = (p.x - cv.c.x) * cv.u.x + (p.z - cv.c.z) * cv.u.z, lz = (p.x - cv.c.x) * cv.n.x + (p.z - cv.c.z) * cv.n.z; if (Math.abs(lx) < cv.mx[0] + 1.2 && Math.abs(lz) < cv.mx[2] + 1.8 && cv.h > 0.8) return true; }
  return inForest(p);
}
// ближайшее укрытие, по возможности — с другой стороны от угрозы
function nearCover(u, r, from) {
  const th = from || threatNear(u, 400);
  let best = null, bs = 1e9;
  const test = (s) => { if ((s.used && s.used !== u) || (B.match && !inArena(s.pos, 1))) return; const d = s.pos.distanceTo(u.pos); if (d > r) return; let sc = d; gridQuery(s.pos, s.pos, 4, _sep2); for (const o of _sep2) if (o !== u && o.alive && o.team === u.team && Math.abs(o.pos.x - s.pos.x) < 4 && Math.abs(o.pos.z - s.pos.z) < 4) sc += 7; if (th) { const tdx = th.x - s.pos.x, tdz = th.z - s.pos.z; const back = ((u.pos.x - th.x) * tdx + (u.pos.z - th.z) * tdz) < 0 ? 0 : 6; sc += back - Math.min(10, Math.hypot(tdx, tdz) / 50); } if (sc < bs) { bs = sc; best = s; } };
  const side = WALL() ? (u.team === 'h' ? 'h' : 'r') : (u.team === attTeam() ? 'r' : 'h');
  for (const cv of covers) { if (Math.abs(cv.c.x - u.pos.x) > r + 6 || Math.abs(cv.c.z - u.pos.z) > r + 6) continue; for (const s of cv.pts[side]) test(s); if (th && cv.pts[side === 'h' ? 'r' : 'h']) { /* укрытие с тыла тоже годится, если угроза с той стороны */ const tz = th.z - cv.c.z; for (const s of cv.pts[side === 'h' ? 'r' : 'h']) if (Math.sign(s.pos.z - cv.c.z) !== Math.sign(tz)) test(s); } }
  for (const s of ROCKSP[side]) if (Math.abs(s.pos.x - u.pos.x) < r && Math.abs(s.pos.z - u.pos.z) < r) test(s);
  for (const s of forestSpots) if (Math.abs(s.pos.x - u.pos.x) < r && Math.abs(s.pos.z - u.pos.z) < r) test(s);
  if (!WALL() || ADVM()) { for (const s of slots.front) test(s); for (const s of slots.rear) test(s); }
  for (const k in POI) for (const s of POI[k].spots) if (!s.mill) test(s);
  if (B.mspots) for (const s of B.mspots) if (Math.abs(s.pos.x - u.pos.x) < r && Math.abs(s.pos.z - u.pos.z) < r) test(s);
  return best;
}
// возвращает true, если боец занят спасением себя в этом кадре
function fearStep(u, dt) {
  if (u.nest || u.mortar || u.carry || u.patient || u.state === 'camp' || u.chute) return false;
  const ordered = u.orderT > B.t;
  const th = u.fear && B.t - (u.fearT || -99) < 6 ? u.fear : null;
  const cq = u.ct && u.ct.alive && u.ctD < 20;   // противник в упор — бегать поздно, бой на месте
  // 1) под плотным огнём на открытом месте — к ближайшему укрытию
  if (!cq && u.supp > 2.2 && !u.spot && !sheltered(u.pos) && B.t > (u.hideT || 0)) {
    u.hideT = B.t + rnd(5, 8);
    const sp = nearCover(u, ordered ? 15 : 35, th);
    if (sp) { sendTo(u, sp, 0, null, true); u.run = true; if (isFriend(u.team) && VO()) VO().shout('supp', u, { cd: 20, r: 35 }); if (isFriend(u.team) && (u.squad === PL.squad || Math.random() < 0.12)) feed((u.squad === PL.squad ? 'Тройка: ' : '') + clsName(u.cls) + ': ' + pickR(['прижали! В укрытие!', 'меня кроют — меняю позицию!', 'плотный огонь, ухожу!'])); return true; }
    // укрытия нет — лечь и вести огонь лёжа
    u.prone = true; u.proneT = B.t + rnd(7, 12); u.state = 'pos'; u.dest = null; if (isFriend(u.team) && u.squad === PL.squad && Math.random() < 0.4) feed('Тройка: ' + clsName(u.cls) + ' — залёг!'); return false;
  }
  // 1б) противник близко (< 70 м), а ты на открытом месте или в толпе — в укрытие, рассредоточиться
  if (B.t > (u.hideT || 0) && B.t > (u.spreadT || 0) && !ordered) {
    const tg = u.target && u.target.alive ? (u.target.isPlayer ? PL.pos : u.target.pos) : th;
    const close = tg && tg.distanceTo(u.pos) < 70 && !cq;
    let crowd = 0; gridQuery(u.pos, u.pos, 4, _sep2); for (const o of _sep2) if (o !== u && o.alive && o.team === u.team && Math.abs(o.pos.x - u.pos.x) < 3.5 && Math.abs(o.pos.z - u.pos.z) < 3.5) crowd++;
    if ((close && !u.spot && !sheltered(u.pos)) || (crowd >= 2 && !inTrench(u.pos))) {
      u.spreadT = B.t + rnd(6, 10);
      const sp = nearCover(u, close ? 30 : 22, tg);
      if (sp && sp !== u.spot) { sendTo(u, sp, rnd(0, 0.5), null, true); u.run = true; return true; }
      if (crowd >= 2) { const a = Math.random() * TAU; sendTo(u, null, rnd(0, 0.5), u.pos.clone().add(_v.set(Math.cos(a) * 7, 0, Math.sin(a) * 7)), true); return true; }
    }
  }
  if (u.prone && B.t > (u.proneT || 0) && u.supp < 1.2) u.prone = false;
  // 2) в укрытии под шквалом — пережидать, не высовываться
  if (u.supp > 4.2) { u.st = Math.max(u.st || 0, rnd(1.2, 2.5)); }
  // 3) тяжело ранен в бою — отойти назад в укрытие, к санитару
  if (u.hp < 40 && th && !u.retreated && B.t > (u.hideT || 0)) {
    u.hideT = B.t + 12; u.retreated = true;
    const dir = u.pos.clone().sub(th).setY(0).normalize();
    const sp = nearCover(u, 45, th) ; const back = u.pos.clone().addScaledVector(dir, 25);
    if (sp && sp.pos.distanceTo(th) > u.pos.distanceTo(th)) sendTo(u, sp, 0, null, true); else sendTo(u, null, 0, back, true);
    u.run = true; u.orderT = B.t + 20; return true;
  }
  // 4) смена позиции: долго на одном месте или по нему пристрелялись
  if (!ordered && u.state === 'pos' && u.target && u.target.alive && B.t > (u.relocT || 0)) {
    if (!u.posT) u.posT = B.t;
    const hot = B.t - (u.hitT || -99) < 4 || (u.supp > 2.6 && B.t - (u.fearT || -99) < 2);
    if (hot || B.t - u.posT > (u.cls === 'sniper' ? 25 : 45)) {
      u.relocT = B.t + rnd(14, 22);
      const tp = u.target.isPlayer ? PL.pos : u.target.pos;
      const sd = Math.random() < 0.5 ? -1 : 1, rt = new V3(-(tp.z - u.pos.z), 0, tp.x - u.pos.x).normalize();
      const goal = u.pos.clone().addScaledVector(rt, sd * rnd(10, 22));
      const sp = nearCover({ pos: goal, team: u.team }, 16, tp);
      if (sp && sp !== u.spot && sp.pos.distanceTo(u.pos) > 5) { sendTo(u, sp, rnd(0.2, 0.8)); u.run = true; u.posT = 0; return true; }
    }
  }
  if (u.state === 'pos' && !u.posT) u.posT = B.t;
  return false;
}
// раненый под огнём: один прикрывает, другой тащит в укрытие, кто-то ставит дым
function rescueTick() {
  for (const d of units) {
    if (!d.down || d.alive || d.dead || d.evac || d.carrier || B.drag === d || isBot(d) || d.sheltered) continue;
    if (B.t - d.downT < 1.5 || B.t < (d.rescueT || 0)) continue;
    const th = threatNear(d, 260); if (!th) continue;
    if (sheltered(d.pos)) { d.sheltered = true; continue; }
    const aliveT = units.filter((h) => h.alive && h.team === d.team).length, carrying = units.filter((h) => h.alive && h.team === d.team && h.carry).length;
    if (carrying >= Math.max(1, Math.floor(aliveT * 0.15))) continue;      // не больше 15% бойцов на выносе — остальные воюют
    const helpers = units.filter((h) => h.alive && h.team === d.team && !isBot(h) && !h.veh && !h.toVeh && !h.carry && !(B.t < (h.noCarryT || 0)) && !h.patient && !h.nest && !h.mortar && !h.chute && h.state !== 'camp' && h.pos.distanceTo(d.pos) < 40 && !(h.orderT > B.t && h.squad && h.squad.bm))
      .sort((a, b) => a.pos.distanceTo(d.pos) - b.pos.distanceTo(d.pos));
    if (helpers.length < 2) continue;                                       // один тащит — второй обязательно прикрывает
    d.rescueT = B.t + 25;
    const carrier = helpers.find((h) => h.cls !== 'mg') || helpers[0], cover = helpers.filter((h) => h !== carrier);
    const dir = th.clone().sub(d.pos).setY(0).normalize();
    // дым между раненым и противником
    const thrower = [carrier, ...cover].find((h) => h.smokes > 0) || units.find((h) => h.alive && h.team === d.team && h.smokes > 0 && h.pos.distanceTo(d.pos) < 60);
    if (thrower) throwSmoke(thrower, d.pos.clone().addScaledVector(dir, rnd(12, 18)));
    else { const rk = units.find((h) => h.alive && h.team === d.team && h.smokeRk > 0 && h.pos.distanceTo(d.pos) < 150); if (rk) { rk.smokeRk--; const at = d.pos.clone().addScaledVector(dir, 25); at.y = terrainH(at.x, at.z) + 1; const org = muzzle(rk, new V3()); const D = org.distanceTo(at), dd = at.clone().sub(org).normalize(); dd.applyAxisAngle(_v3.set(-dd.z, 0, dd.x).normalize(), HOOK.rocketElev(D)); launchRocket(org, dd, rk.team, false, rk, true); } }
    // прикрытие: двое бьют по угрозе
    cover.slice(0, 2).forEach((h) => { h.coverT = B.t + 14; h.st = 0; });
    // носильщик тащит за ближайшее укрытие (подальше от угрозы)
    const sp = nearCover(d, 35, th);
    let to = sp ? sp.pos.clone() : d.pos.clone().addScaledVector(dir, -22);
    if (sp && sp.pos.distanceTo(th) < d.pos.distanceTo(th) - 3) to = d.pos.clone().addScaledVector(dir, -22);
    carrier.carry = d; d.carrier = carrier; d.carryTo = to; d.carryT0 = B.t; if (carrier.spot) { carrier.spot.used = null; carrier.spot = null; } carrier.state = 'carry'; carrier.target = null;
    if (isFriend(d.team) && VO()) VO().shout(thrower && Math.random() < 0.4 ? 'smoke' : 'drag', carrier, { cd: 14 });
    if (isFriend(d.team) && (d.squad === PL.squad || carrier.squad === PL.squad || Math.random() < 0.4)) feed(clsName(carrier.cls) + ': ' + (thrower ? 'дым! ' : '') + 'прикрой — вытаскиваю раненого (' + clsName(d.cls) + ')!', 'me');
  }
}

// ===================== ТАКТИКА: целеуказание, разведка, расчёты, рубежи, замыслы =====================
// --- целеуказание: точка для миномётов и пулемётов (от разведки, командиров отделений и игрока) ---
function designate(team, pos, by, silent) {
  const L = B.tgt[team]; const p = pos.clone(); p.y = terrainH(p.x, p.z);
  let q = L.find((x) => x.pos.distanceTo(p) < 45);
  if (q) { q.pos.lerp(p, 0.5); q.t = B.t; q.n++; }
  else { q = { pos: p, t: B.t, by: by || '', n: 1 }; L.push(q); if (L.length > 6) L.shift(); }
  if (!silent && isFriend(team)) { B.mark = { pos: p.clone(), name: 'Цель: ' + (by || ''), t: B.t + 25 }; }
  return q;
}
function tgtFor(team, from, rmin, rmax) {
  let best = null;
  for (const q of B.tgt[team]) { if (B.t - q.t > 45) continue; const d = q.pos.distanceTo(from); if (d < rmin || d > rmax || friendNear(team, q.pos, 35)) continue; if (!best || q.t > best.t) best = q; }
  return best;
}
HOOK.designate = function () {
  if (!B.active || !PL.alive) return;
  let pt = AIM.mode === 'bino' && LRF.pt && LRF.t > 0 ? LRF.pt.clone() : laserPoint();
  if (!pt) { feed('Целеуказание: наведите прицел или бинокль на цель'); return; }
  const d = pt.distanceTo(PL.pos);
  if (d < 60) { feed('Слишком близко — цель дальше 60 м', 'bad'); return; }
  showLaser(pt); designate(B.side, pt, 'от вас');
  const mo = mortars.filter((m) => m.team === B.side && m.crew.some((c) => c.alive)).length, mg = nests.filter((n) => n.crew.some((c) => c.alive)).length + units.filter((u) => u.alive && u.team === B.side && u.cls === 'mg').length;
  feed('Вы: цель — кв. ' + grid(pt) + ', ' + Math.round(d) + ' м. ' + (mo ? 'Миномёты (' + mo + ') и ' : '') + 'пулемёты (' + mg + '): огонь по точке!', 'me');
};
// --- разведка: двойки на фланговых высотах, доклад и целеуказание ---
function setupRecon() {
  B.recon = [];
  if (B.pts || B.match) return;
  for (const team of ['h', 'r']) {
    if (!(team === 'h' || B.pvp)) continue;
    let ops;
    if (WALL()) { const me = B.wm[team], en = B.wm[enemyTeam(team)], mz = me[1] + (en[1] - me[1]) * 0.33; ops = [[me[0] - 260, mz], [me[0] + 260, mz]]; }
    else if (team === defTeam()) ops = [[-380, -640], [330, -560]];                 // курганы перед высотой
    else if (B.scen === 'att') ops = [[-300, -330], [270, -300]];                  // десант: фланги высоты
    else ops = [[-420, -980], [380, -930]];                                        // наступающие с севера: у переправы
    const pool = units.filter((u) => u.team === team && u.alive && !u.nest && !u.mortar && !u.chute && (u.cls === 'rifle' || u.cls === 'sniper') && u.squad && !u.squad.static && !u.squad.player);
    ops.forEach((op, k) => {
      const opV = new V3(op[0], terrainH(op[0], op[1]), op[1]);
      pool.sort((a, b) => a.pos.distanceTo(opV) - b.pos.distanceTo(opV));
      const two = pool.splice(0, 2); if (two.length < 2) return;
      const g = { id: team + 'rc' + k, team, name: 'Разведка (' + (op[0] < 0 ? 'левый' : 'правый') + ' фланг)', members: two, static: true, recon: true, rphase: 'go', op: opV, order: 'hold' };
      two.forEach((u) => { u.squad.members = u.squad.members.filter((m) => m !== u); u.squad = g; u.recon = g; if (u.state === 'camp') u.state = 'pos'; });
      squads.push(g); B.recon.push(g);
    });
  }
  const mine = B.recon.filter((g) => g.team === B.side);
  if (mine.length) cmdSay('Выслать разведку на фланги: ' + mine.map((g) => g.name.replace('Разведка ', '') + ' — кв. ' + grid(g.op)).join(', ') + '. Обо всём докладывать, давать целеуказание миномётам.');
}
function reconTick() {
  for (const g of B.recon || []) {
    const al = g.members.filter((m) => m.alive);
    if (!al.length || !g.recon) continue;
    // свои основные силы выбиты или отходят — разведке незачем сидеть в поле
    if (g.rphase !== 'back' && !units.some((u) => u.team === g.team && u.alive && !u.recon && !u.nest && !u.mortar && !u.mortarU && !u.crawl)) { reconDissolve(g, al); continue; }
    if (g.rphase === 'go') {
      if (!g.sent) { g.sent = true; al.forEach((u, i) => { const p = g.op.clone().add(_v.set((i - 0.5) * 9, 0, 0)); const sp = nearCover({ pos: p, team: g.team, alive: true }, 45); sendTo(u, sp, i * 0.6, sp ? null : p, true); u.orderT = B.t + 600; u.run = true; }); }
      if (al.every((u) => u.state !== 'move') || al.some((u) => u.pos.distanceTo(g.op) < 30)) { g.rphase = 'watch'; if (isFriend(g.team)) feed(g.name + ': на позиции, кв. ' + grid(g.op) + '. Наблюдаю', 'me'); }
    } else if (g.rphase === 'watch') {
      al.forEach((u) => { u.crouchT = 1; if (!u.target) u.prone = true; u.orderT = Math.max(u.orderT || 0, B.t + 30); });
      const near = [...TK[g.team].entries()].some(([e, q]) => B.t - q.t < 10 && (e.isPlayer ? PL.alive : e.alive) && al.some((u) => q.pos.distanceTo(u.pos) < 170));
      if (near || al.length < g.members.length) {
        g.rphase = 'back';
        if (isFriend(g.team)) cmdSay(g.name + ': противник рядом — отхожу к своим!');
        const home = g.team === defTeam() && !WALL() ? (slots.front.find((s) => !s.used) || slots.rear.find((s) => !s.used)) : null;
        const fr = squads.filter((q) => q.team === g.team && !q.static && !q.recon && q.members.some((m) => m.alive)).map((q) => groupCenter(q)).filter(Boolean).sort((a, b) => a.distanceTo(g.op) - b.distanceTo(g.op))[0];
        al.forEach((u, i) => { u.prone = false; u.orderT = 0; sendTo(u, i === 0 ? home : null, i * 0.8, home && i === 0 ? null : (fr || (home ? home.pos : u.pos)).clone().add(_v.set(gauss() * 6, 0, gauss() * 6)), true); u.run = true; u.orderT = B.t + 60; });
      }
    } else if (g.rphase === 'back' && al.every((u) => u.state !== 'move')) {
      reconDissolve(g, al);
    }
  }
}
function reconDissolve(g, al) {
  const foe = enemyTeam(g.team), goal = WALL() ? new V3(B.wm[foe][0], 0, B.wm[foe][1]) : HILLV.clone();
  g.recon = false; g.static = false; g.phase = 'bound'; g.order = 'hold'; g.route = [[goal.x, goal.z]]; g.wi = 0; g.goal = null; g.turn = 0; g.tactic = 'front';
  al.forEach((u) => { u.recon = null; u.orderT = 0; u.prone = false; });
}
function reconReport(team, e, pos, who) {
  if (!who || who.isPlayer || !who.alive) return;
  const g = who.recon;
  if (g && (B.t - (g.repT || -99) > 25 || (B.t - (g.repT || -99) > 10 && grid(pos) !== g.repG))) {
    g.repT = B.t; g.repG = grid(pos);
    let n = 0; for (const [e2, q] of TK[team]) if (B.t - q.t < 15 && q.pos.distanceTo(pos) < 60) n++;
    designate(team, pos, g.name, true);
    if (isFriend(team)) cmdSay(g.name + ': противник, ~' + Math.max(1, n) + ' чел., кв. ' + grid(pos) + ', ' + Math.round(pos.distanceTo(who.pos)) + ' м от нас. Даю целеуказание миномётам и пулемётам');
  } else if ((who.cls === 'lead' || who.cls === 'sniper') && B.t - (who.desT || -99) > 20) { who.desT = B.t; designate(team, pos, clsName(who.cls), true); }
}
// --- расчёты: пулемёт и миномёт — приоритет, выбывший расчёт замещают ---
function crewTick() {
  const lineLost = (team) => B.line && B.line[team] >= 2;
  for (const n of nests) {
    n.crew = n.crew.filter((c) => c.alive);
    if (n.crew.length || B.mounted === n || (n.repl && n.repl.alive && n.repl.toCrew === n) || lineLost('h') || B.scen !== 'def') continue;
    if (!units.some((u) => u.team === 'r' && u.alive && u.pos.distanceTo(n.pos) < 900)) continue;
    const c = units.filter((u) => u.alive && u.team === 'h' && !isBot(u) && ['rifle', 'mg', 'lead'].includes(u.cls) && !u.carry && !u.patient && !u.nest && !u.mortar && !u.recon && !u.chute && u.state !== 'camp' && !(u.squad && u.squad.player) && u.pos.distanceTo(n.pos) < 160).sort((a, b) => a.pos.distanceTo(n.pos) - b.pos.distanceTo(n.pos))[0];
    if (!c) continue;
    c.toCrew = n; n.repl = c; const back = n.pos.clone().add(_v.set(Math.sin(n.yaw) * 0.95, 0, Math.cos(n.yaw) * 0.95));
    sendTo(c, null, 0, back, true); c.orderT = B.t + 45; c.run = true;
    if (isFriend('h')) feed(clsName(c.cls) + ': расчёт «Корда» выбыл — встаю за пулемёт!', 'me');
  }
  for (const m of mortars) {
    if (!m.team || m.player || S.mortars === false) continue;
    m.crew = m.crew.filter((c) => c.alive);
    if (m.crew.length || (m.repl && m.repl.alive && m.repl.toCrew === m)) continue;
    if (m.fixed && lineLost(m.team) && B.line[m.team] >= 3) continue;
    if (!m.shots) continue;                                       // замещаем только работавший миномёт
    const c = units.filter((u) => u.alive && u.team === m.team && !isBot(u) && !(B.stN >= 2) && ['rifle', 'lead', 'mortar'].includes(u.cls) && !u.carry && !u.patient && !u.nest && !u.mortar && !u.recon && !u.chute && !(u.squad && u.squad.player) && u.pos.distanceTo(m.pos) < 180).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0];
    if (!c) continue;
    c.toCrew = m; m.repl = c; sendTo(c, null, 0, m.pos.clone().add(_v.set(1.1, 0, 0.6)), true); c.orderT = B.t + 45; c.run = true;
    if (isFriend(m.team)) feed(clsName(c.cls) + ': встаю к миномёту вместо выбывшего расчёта', 'me');
  }
}
// охрана расчётов: противник у пулемёта или миномёта — двое ближайших прикрывают
function guardTick() {
  const posts = nests.filter((n) => n.crew.some((c) => c.alive)).map((n) => ({ o: n, team: 'h' })).concat(mortars.filter((m) => m.team && m.crew.some((c) => c.alive)).map((m) => ({ o: m, team: m.team })));
  for (const { o, team } of posts) {
    if (B.t < (o.guardT || 0)) continue;
    let th = null, bd = 150; for (const q of TK[team].values()) { if (B.t - q.t > 12) continue; const d = q.pos.distanceTo(o.pos); if (d < bd) { bd = d; th = q.pos; } }
    if (!th) continue;
    o.guardT = B.t + 30;
    const gs = units.filter((u) => u.alive && u.team === team && !isBot(u) && ['rifle', 'mg', 'lead', 'rpg'].includes(u.cls) && !u.carry && !u.patient && !u.nest && !u.mortar && !u.recon && !u.toCrew && !u.chute && u.state !== 'camp' && !(u.orderT > B.t) && !(u.squad && (u.squad.player || u.squad.bm)) && u.pos.distanceTo(o.pos) < 130)
      .sort((a, b) => a.pos.distanceTo(o.pos) - b.pos.distanceTo(o.pos)).slice(0, 2);
    gs.forEach((u, i) => { const p = o.pos.clone().lerp(th, Math.min(0.5, 14 / Math.max(1, bd))).add(_v.set((i ? 1 : -1) * 6, 0, 0)); const sp = nearCover({ pos: p, team, alive: true }, 18, th); sendTo(u, sp, i * 0.4, sp ? null : p, true); u.orderT = B.t + 30; u.run = true; });
    if (gs.length && isFriend(team) && Math.random() < 0.5) feed(clsName(gs[0].cls) + ': противник у ' + (o.piv ? '«Корда»' : 'миномёта') + ' — прикрываем расчёт!', 'me');
  }
}
function crewArrive(u) {
  const o = u.toCrew; if (!o) return false;
  if (u.state === 'move') return false;
  if (Math.hypot(u.pos.x - o.pos.x, u.pos.z - o.pos.z) > 3.5) { if (!(u.orderT > B.t)) { u.toCrew = null; o.repl = null; } return false; }
  if (o.piv) { u.nest = o; o.crew.push(u); if (!o.wp) o.wp = W_('kord'); } else { u.mortar = o; o.crew.push(u); o.cool = Math.max(o.cool || 0, 4); }
  if (u.spot) { u.spot.used = null; u.spot = null; }
  u.toCrew = null; o.repl = null; u.orderT = 0; u.prone = false;
  return true;
}
// --- рубежи эшелонированной обороны: передняя траншея → вторая → рубеж лагеря → деревня ---
const LINE_NAME = ['первая траншея', 'вторая траншея', 'рубеж лагеря', 'деревня'], LINE_TO = ['первую траншею', 'вторую траншею', 'рубеж лагеря', 'деревню'];
let CAMPLINE = null;
function campLineSpots() {
  if (CAMPLINE) return CAMPLINE;
  const sp = [];
  for (const m of mortars) if (m.fixed) for (const a of [-0.6, 0, 0.6]) { const x = m.pos.x + Math.sin(a) * 2.7, z = m.pos.z - Math.cos(a) * 2.7; sp.push(spotAt(x, z, 0)); }
  for (const a of [-0.5, 0, 0.5]) { const x = 6 + Math.sin(a) * 3, z = 66 - Math.cos(a) * 3; sp.push(spotAt(x, z, 0)); }
  for (const k of ['camp', 'mill', 'belt']) if (POI[k]) POI[k].spots.forEach((s) => sp.push(s));
  CAMPLINE = { name: LINE_NAME[2], spots: sp, center: new V3(0, terrainH(0, 95), 95) };
  return CAMPLINE;
}
function lineCenter(i) {
  if (i === 0 || i === 1) { const a = i === 0 ? slots.front : slots.rear; return a.reduce((s, q) => s.add(q.pos), new V3()).divideScalar(Math.max(1, a.length)); }
  if (i === 2) return campLineSpots().center;
  return VILL.clone();
}
function inLine(i, p) {
  const r = Math.hypot(p.x * 0.85, p.z - HILL.cz);
  if (i === 0) return p.z < HILL.cz && r < 195;                    // на передней траншее или дальше в тыл
  if (i === 1) return p.z < HILL.cz + 10 && r < 140;
  if (i === 2) return p.z > HILL.cz - 30 && Math.abs(p.x) < 320 && p.z < 200;
  return false;
}
function lineTick(DT, AT, dN, d0) {
  B.line = B.line || { h: 0, r: 0 };
  const L = B.line[DT]; if (L >= 3 || B.fallback) return;
  if (B.lineBase == null) B.lineBase = dN;
  const fight = (u) => u.alive && !u.crawl && !u.chute;
  const aNear = units.filter((u) => u.team === AT && fight(u) && inLine(L, u.pos)).length + (PL.alive && PL.team === AT && inLine(L, PL.pos) ? 1 : 0);
  const dNear = units.filter((u) => u.team === DT && fight(u) && inLine(L, u.pos)).length + (PL.alive && PL.team === DT && inLine(L, PL.pos) ? 1 : 0);
  const hurt = B.t - ((B.dmgT && B.dmgT[DT]) || -99) < 30;
  const keep = (B.defPlan === 'стойкая' ? 0.5 : 0.62) * (L >= 2 ? 0.75 : 1);   // лагерь держат упорнее траншей
  const over = L >= 2 ? aNear >= Math.max(3, dNear * 1.6) : aNear >= 2 && aNear >= dNear * 1.3;
  if (over || (hurt && dN <= B.lineBase * keep && dN >= 2)) {
    const why = aNear >= 2 ? 'Противник ворвался на ' + LINE_TO[L] : 'Тяжёлые потери на рубеже';
    B.line[DT] = L + 1; B.lineBase = dN;
    if (L + 1 >= 3) { retreatTo(DT, why); return; }
    stepBack(DT, L + 1, why);
  }
}
function stepBack(team, idx, why) {
  const spots = idx === 1 ? slots.rear : campLineSpots().spots, c = lineCenter(idx);
  if (isFriend(team)) { cmdSay(why + '! Отходим на ' + LINE_TO[idx] + ' перекатами — одни прикрывают, другие бегут! Пулемёты и миномёты — прикрыть отход.'); if (PL.alive) { const ns = spots.filter((s) => !s.used).sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0]; if (ns) { B.pslot = { pos: ns.pos.clone(), text: 'Отход: ' + LINE_NAME[idx] }; B.obj2 = { pos: ns.pos.clone(), text: B.pslot.text + ', кв. ' + grid(ns.pos) }; } } }
  else feed('Противник отходит на ' + LINE_TO[idx], 'me');
  if (PL.squad && PL.squad.team === team && isFriend(team)) { PL.squad.order = 'follow'; PL.squad.members.forEach((m) => { m.orderT = 0; }); }
  for (const sq of squads) {
    if (sq.team !== team || sq.player || sq.recon) continue;
    const keepNest = idx < 2, keepMortar = idx < 3;
    sq.members.forEach((m) => { if (!m.alive) return; if (m.nest && !keepNest) { m.nest.crew = m.nest.crew.filter((c) => c !== m); m.nest = null; } if (m.mortar && !(keepMortar && m.mortar.fixed)) { m.mortar.crew = m.mortar.crew.filter((c) => c !== m); m.mortar = null; } if (m.state === 'camp') m.state = 'pos'; });
    if (sq.static && sq.members.every((m) => !m.alive || m.nest || m.mortar)) continue;
    sq.order = 'line';
    const cc = groupCenter(sq) || c;
    boundMove(sq, c.clone().add(_v.set(clamp(cc.x, -200, 200) * 0.5 + gauss() * 15, 0, gauss() * 8)), spots);
  }
}
// --- замыслы командира (как в шахматах: разные планы у каждой стороны) ---
const PLANS = {
  front: 'фронтальный удар с огневой поддержкой и обходом',
  pincer: 'двойной охват: оба фланга одновременно, центр сковывает огнём',
  weak: 'разведка, затем сосредоточенный удар по слабому сектору',
  probe: 'разведка боем: одно отделение прощупывает, остальные ждут и бьют туда, где слабее',
  smoke: 'атака под сплошной дымовой завесой',
  armor: 'бронегруппа впереди: техника выходит раньше и давит огнём, пехота идёт за бронёй',
  infil: 'просачивание: отделения дробятся на двойки-тройки и обходят позиции с флангов',
};
// дробим отделение на две малые группы (для просачивания)
function splitSquad(g) {
  const al = g.members.filter((m) => m.alive); if (al.length < 4) return null;
  const half = al.slice(Math.ceil(al.length / 2));
  const n = Object.assign({}, g, { id: g.id + 'b', name: g.name + '-2', members: [], bm: null, smoked: false });
  if (g.route) n.route = g.route.map((a) => a.slice());
  for (const m of half) { g.members = g.members.filter((x) => x !== m); m.squad = n; n.members.push(m); }
  squads.push(n); return n;
}
function choosePlans() {
  B.plan = {}; B.planT = {};
  if (B.match) return;
  const atk = WALL() ? ['h', 'r'] : [attTeam()];
  for (const team of atk) {
    if (!(team === 'h' || B.pvp)) continue;
    const keys = Object.keys(PLANS), plan = (window.__plan && PLANS[window.__plan]) ? window.__plan : keys[(Math.random() * keys.length) | 0];   // __plan — только для тестов
    B.plan[team] = plan;
    const sq = squads.filter((g) => g.team === team && !g.static && !g.player && !g.recon && g.members.length);
    if (plan === 'pincer') sq.forEach((g, i) => { g.tactic = i % 3 === 2 ? 'support' : i % 2 ? 'flankR' : 'flankL'; });
    else if (plan === 'weak' || plan === 'probe') { B.planT[team] = B.t + (plan === 'weak' ? rnd(70, 100) : rnd(50, 70)); sq.forEach((g, i) => { if (plan === 'probe' ? i > 0 : g.tactic !== 'support') { g.planWait = true; g.tactic = 'front'; } }); }
    else if (plan === 'smoke') sq.forEach((g) => { g.members.forEach((m) => { if (m.cls === 'lead' || m.cls === 'rifle') m.smokes = (m.smokes || 0) + 1; }); });
    else if (plan === 'armor') {
      // техника выходит в 2 раза раньше, пехота выжидает ~минуту и идёт следом
      if (B.campEv) { let k = 0; for (const e of B.campEv) if (e.team === team && e.type === 'veh') { e.t = Math.max(20, e.t * 0.5); if (k++ === 0) e.t = 25; } }
      B.planT[team] = B.t + rnd(55, 75); sq.forEach((g) => { if (g.tactic !== 'support') { g.planWait = true; g.tactic = 'front'; } });
    } else if (plan === 'infil') {
      const nw = []; for (const g of sq) { if (g.motor || g.cveh) continue; const n = splitSquad(g); if (n) nw.push(n); }
      [...sq, ...nw].forEach((g, i) => { if (g.tactic !== 'support') g.tactic = ['flankL', 'flankR', 'front'][i % 3]; g.members.forEach((m) => { if (m.cls === 'lead') m.smokes = (m.smokes || 0) + 1; }); });
    }
    if (isFriend(team)) cmdSay('Замысел: ' + PLANS[plan] + '.');
  }
  if (!WALL()) { B.defPlan = window.__dplan || pickR(['эшелонированная', 'стойкая', 'подвижная']); if (isFriend(defTeam())) cmdSay('Оборона ' + B.defPlan + ': ' + (B.defPlan === 'стойкая' ? 'держать каждый рубеж до последнего, отход только по приказу' : B.defPlan === 'подвижная' ? 'гибко: малые группы контратакуют при каждой возможности, броня — подвижный резерв' : 'изматывать на каждом рубеже и отходить перекатами, сберегая людей') + '. Разведка — на фланги, пулемёты и миномёты — по целеуказаниям.'); }
}
function planTick(team) {
  if (!B.planT || !B.planT[team] || B.t < B.planT[team]) return;
  B.planT[team] = 0;
  const foe = enemyTeam(team), goal = WALL() ? new V3(B.wm[foe][0], 0, B.wm[foe][1]) : HILLV;
  let l = 0, r = 0; for (const [e, q] of TK[team]) { if (B.t - q.t > 60) continue; if (q.pos.x < goal.x - 60) l++; else if (q.pos.x > goal.x + 60) r++; }
  const side = l === r ? (Math.random() < 0.5 ? 'flankL' : 'flankR') : l < r ? 'flankL' : 'flankR';
  const sq = squads.filter((g) => g.team === team && !g.static && !g.player && g.members.some((m) => m.alive));
  sq.forEach((g, i) => { g.planWait = false; if (g.tactic !== 'support') g.tactic = i % 3 === 0 ? 'front' : side; if (g.phase === 'hold') { g.phase = 'bound'; g.holdT = 0; } });
  if (isFriend(team)) cmdSay('Разведка доложила: слабее всего ' + (side === 'flankL' ? 'левый' : 'правый') + ' фланг противника (' + Math.min(l, r) + ' против ' + Math.max(l, r) + '). Главный удар — туда!');
}
// ===================== РЕЖИМ «МАТЧИ»: короткие командные бои на компактных картах =====================
const ARENAS = {
  village: { name: 'Деревня', rect: [-130, 230, 48, 372], sp: { h: [[-121, 268], [-122, 300], [-118, 338], [-106, 357]], r: [[40, 262], [42, 298], [38, 336], [22, 357]] }, pts: [['А', -80, 282], ['Б', -40, 290], ['В', -2, 334]] },
  hill: { name: 'Высота 112', rect: [-190, -175, 190, 125], sp: { h: [[-172, 12], [-168, 62], [-160, 104], [-170, -42]], r: [[172, 12], [168, 62], [160, 104], [170, -42]] }, pts: [['А', -105, -60], ['Б', 0, 40], ['В', 105, -60]] },
  camp: { name: 'Лагерь', rect: [-82, 52, 82, 166], sp: { h: [[-76, 70], [-76, 108], [-74, 150]], r: [[76, 70], [76, 112], [74, 150]] }, pts: [['А', -50, 86], ['Б', 0, 120], ['В', 52, 152]] },
  efort: { name: 'Опорник', rect: [-132, -2078, 122, -1878], sp: { h: [[-80, -1886], [0, -1888], [80, -1886]], r: [[-80, -2070], [0, -2072], [70, -2070]] }, pts: [['А', -60, -1955], ['Б', 5, -2025], ['В', 70, -1955]] },
};
const MMODES = { tdm: 'Командный бой', dom: 'Захват точек', elim: 'Ликвидация', adv: 'Наступление' };
const DIFFS = [{ n: 'Новобранец', spread: 2.1, react: 1.9 }, { n: 'Боец', spread: 1.45, react: 1.35 }, { n: 'Ветеран', spread: 1.05, react: 1.0 }, { n: 'Элита', spread: 0.8, react: 0.78 }];
const BOTNAMES = ['Сокол', 'Ворон', 'Тень', 'Бизон', 'Гроза', 'Кедр', 'Шаман', 'Барс', 'Вьюга', 'Гюрза', 'Кобра', 'Рысь', 'Филин', 'Беркут', 'Туман', 'Скиф', 'Аргон', 'Таран', 'Ястреб', 'Медведь', 'Лис', 'Седой', 'Дрозд', 'Корсар', 'Буран', 'Варяг', 'Гранит', 'Дизель', 'Кречет', 'Сапсан', 'Ураган', 'Факел', 'Штиль', 'Пума', 'Север', 'Кит', 'Зубр', 'Вектор', 'Борей', 'Пеленг'];
const MCOMP = ['lead', 'rifle', 'mg', 'rifle', 'sniper', 'rifle', 'rpg', 'rifle', 'mg', 'rifle'];
const skillOf = (u) => (B.skill && B.skill[u.team]) || DIFFS[2];
const inArena = (p, pad) => { const r = B.match.A.rect, k = pad || 0; return p.x > r[0] + k && p.x < r[2] - k && p.z > r[1] + k && p.z < r[3] - k; };
function clampArena(p, pad) { const r = B.match.A.rect, k = pad || 1.5; p.x = clamp(p.x, r[0] + k, r[2] - k); p.z = clamp(p.z, r[1] + k, r[3] - k); return p; }
// --- интерфейс матча ---
const MUI = {};
(function () {
  const mk = (id, cls) => { const d = document.createElement('div'); d.id = id; if (cls) d.className = cls; d.hidden = true; document.body.appendChild(d); return d; };
  MUI.kf = mk('kfeed'); MUI.pop = mk('mpop'); MUI.dead = mk('mdead', 'panel'); MUI.board = mk('mboard', 'panel'); MUI.count = mk('mcount'); MUI.edge = mk('medge');
  $('bbar').addEventListener('pointerdown', (e) => { if (!B.match) return; e.preventDefault(); e.stopPropagation(); MUI.board.hidden = !MUI.board.hidden; if (!MUI.board.hidden) drawBoard(); });
  MUI.board.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); MUI.board.hidden = true; });
})();
function mPop(text, cls) {
  if (VO()) VO().onFeed(text);
  const d = document.createElement('div'); d.className = 'mp ' + (cls || ''); d.textContent = text; MUI.pop.appendChild(d); MUI.pop.hidden = false;
  while (MUI.pop.children.length > 4) MUI.pop.removeChild(MUI.pop.firstChild);
  setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 2600);
}
function xpGain(n, label) { const M = B.match; if (!M) return; M.xp += n; M.xpLog[label] = (M.xpLog[label] || 0) + n; mPop('+' + n + ' ' + label, 'xp'); }
function addKF(kr, vr, weap, head, tk) {
  const d = document.createElement('div'), me = B.side;
  const nm = (r) => r ? '<b class="' + (r.isPlayer ? 'me' : r.team === me ? 'fr' : 'en') + '">' + r.name + '</b>' : '<b class="nn">—</b>';
  d.innerHTML = (kr && kr !== vr ? nm(kr) + ' ' : '') + '<i>' + (weap || '✸') + (head ? ' ✪' : '') + '</i> ' + nm(vr) + (tk ? ' <i class="tk">свой</i>' : '');
  MUI.kf.appendChild(d); MUI.kf.hidden = false;
  while (MUI.kf.children.length > 5) MUI.kf.removeChild(MUI.kf.firstChild);
  setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 7000);
}
function drawBoard() {
  const M = B.match; if (!M) return;
  const me = B.side, row = (r) => '<tr class="' + (r.isPlayer ? 'me' : '') + (r.unit && !r.unit.alive && !r.isPlayer ? ' dead' : '') + '"><td>' + r.name + '</td><td>' + r.k + '</td><td>' + r.d + '</td><td>' + r.a + '</td><td>' + r.sc + '</td></tr>';
  const side = (t) => M.roster.filter((r) => r.team === t).sort((a, b) => b.sc - a.sc || b.k - a.k);
  const tn = (t) => (t === 'h' ? 'ЗЕЛЁНЫЕ' : 'СЕРЫЕ');
  MUI.board.innerHTML = '<div class="bh">' + MMODES[M.mode] + ' · ' + M.A.name + ' · ' + DIFFS[M.cfg.diff].n + '</div>' + ['h', 'r'].map((t) => '<table class="' + (t === me ? 'mine' : 'foe') + '"><tr><th>' + tn(t) + ' · ' + (M.mode === 'elim' ? M.rounds[t] : M.score[t]) + '</th><th>У</th><th>С</th><th>П</th><th>Очки</th></tr>' + side(t).map(row).join('') + '</table>').join('') + '<div class="bn">У — убийства, С — смерти, П — помощь. Нажмите, чтобы закрыть</div>';
}
// --- арена: границы, точки, позиции ---
function mkBounds(rect) {
  const pts = [], st = 9, [x0, z0, x1, z1] = rect;
  for (let x = x0; x <= x1; x += st) { pts.push([x, z0]); pts.push([x, z1]); }
  for (let z = z0 + st; z < z1; z += st) { pts.push([x0, z]); pts.push([x1, z]); }
  const geo = merge([CY(0.05, 0.06, 1.5, 0, 0.75, 0, 0xe8e4dc), CY(0.065, 0.065, 0.32, 0, 1.36, 0, 0xc8281e), CY(0.065, 0.065, 0.16, 0, 0.9, 0, 0xc8281e)]);
  const im = new THREE.InstancedMesh(geo, lamV, pts.length); im.frustumCulled = false; const d = new THREE.Object3D();
  pts.forEach(([x, z], i) => { d.position.set(x, terrainH(x, z), z); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
  scene.add(im); B.mBounds = im;
}
function mkMatchPoints(list) {
  B.pts = list.map(([n, x, z]) => {
    const p = { n, pos: new V3(x, terrainH(x, z), z), own: null, cap: 0 };
    const gr = new THREE.Group(); gr.position.copy(p.pos);
    gr.add(new THREE.Mesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x555a5e })));
    p.flagM = new THREE.MeshLambertMaterial({ color: 0xbdbdbd, emissive: 0x111111 }); gr.add(new THREE.Mesh(flagGeo, p.flagM));
    scene.add(gr); ptsMeshes.push(gr); return p;
  });
}
function buildMatchSpots(A) {
  const out = [], inR = (p) => p.x > A.rect[0] + 2 && p.x < A.rect[2] - 2 && p.z > A.rect[1] + 2 && p.z < A.rect[3] - 2;
  const add = (s) => { if (s && s.pos && !s.mill && !s.via && inR(s.pos) && out.indexOf(s) < 0) out.push(s); };
  slots.front.forEach(add); slots.rear.forEach(add);
  for (const k in POI) POI[k].spots.forEach((s) => { if (!s.mill) add(s); });
  campLineSpots().spots.forEach(add);
  ROCKSP.h.concat(ROCKSP.r).forEach(add);
  for (const cv of covers) {
    if (!inR(cv.c)) continue;
    cv.pts.h.concat(cv.pts.r).forEach(add);
    if (!cv.struct || cv.ns) continue;
    const hx = cv.mx[0], hz = cv.mx[2];
    const loc = hx >= 1.8 && hz >= 1.8 ? [[hx + 0.9, hz + 0.9], [-hx - 0.9, hz + 0.9], [hx + 0.9, -hz - 0.9], [-hx - 0.9, -hz - 0.9], [0, hz + 1.1], [0, -hz - 1.1]] : hx >= 2 ? [[-hx * 0.5, hz + 0.9], [hx * 0.5, hz + 0.9], [-hx * 0.5, -hz - 0.9], [hx * 0.5, -hz - 0.9]] : [];
    for (const [lx, lz] of loc) {
      const x = cv.c.x + cv.u.x * lx + cv.n.x * lz, z = cv.c.z + cv.u.z * lx + cv.n.z * lz;
      if (SOLID.some((s) => { const a = (x - s.c.x) * s.u.x + (z - s.c.z) * s.u.z, b = (x - s.c.x) * s.n.x + (z - s.c.z) * s.n.z; return Math.abs(a) < s.hx + 0.4 && Math.abs(b) < s.hz + 0.4; })) continue;
      add({ pos: new V3(x, terrainH(x, z), z), used: null, yaw: 0 });
    }
  }
  return out;
}
function spotNearM(team, from, toward, minD, maxD) {
  const tx = toward.x - from.x, tz = toward.z - from.z, tl = Math.hypot(tx, tz) || 1;
  if (minD > 0) minD = Math.min(minD, tl * 0.4); if (maxD > 0) maxD = Math.min(maxD, tl + 15);
  let best = null, bs = Infinity;
  for (const p of B.mspots || []) {
    if (p.used) continue;
    const ox = p.pos.x - from.x, oz = p.pos.z - from.z, along = (ox * tx + oz * tz) / tl;
    if (along < minD || along > maxD) continue;
    const side = Math.abs(ox * tz - oz * tx) / tl; if (side > 45) continue;
    let crowd = 0; for (const u of units) if (u.alive && u.team === team && Math.abs(u.pos.x - p.pos.x) < 4 && Math.abs(u.pos.z - p.pos.z) < 4) crowd++;
    const sc = Math.abs(along - (minD + maxD) / 2) * 0.5 + side * 0.8 + crowd * 8 + Math.random() * 6;
    if (sc < bs) { bs = sc; best = p; }
  }
  return best;
}
function pickSpawn(team) {
  const A = B.match.A, list = A.sp[team];
  const foes = units.filter((u) => u.alive && u.team !== team).map((u) => u.pos); if (PL.alive && PL.team !== team) foes.push(PL.pos);
  let best = list[0], bs = -1;
  for (const s of list) { let m = 1e9; for (const f of foes) m = Math.min(m, Math.hypot(f.x - s[0], f.z - s[1])); const sc = Math.min(m, 400) + Math.random() * 25; if (sc > bs) { bs = sc; best = s; } }
  for (let k = 0; k < 8; k++) {
    const x = best[0] + gauss() * 3, z = best[1] + gauss() * 3;
    if (!SOLID.some((s) => { const a = (x - s.c.x) * s.u.x + (z - s.c.z) * s.u.z, b = (x - s.c.x) * s.n.x + (z - s.c.z) * s.n.z; return Math.abs(a) < s.hx + 0.6 && Math.abs(b) < s.hz + 0.6; })) return new V3(x, terrainH(x, z), z);
  }
  return new V3(best[0], terrainH(best[0], best[1]), best[1]);
}
function arenaCenter() { const r = B.match.A.rect; return new V3((r[0] + r[2]) / 2, 0, (r[1] + r[3]) / 2); }
function mSquadFor(team) { return squads.find((g) => g.mteam === team && g.members.filter((m) => m.alive).length < 5) || squads.filter((g) => g.mteam === team).sort((a, b) => a.members.filter((m) => m.alive).length - b.members.filter((m) => m.alive).length)[0]; }
function spawnRec(rec) {
  const p = pickSpawn(rec.team), c = arenaCenter();
  const u = makeUnit(rec.team, rec.cls, p, faceYaw(c.x - p.x, c.z - p.z));
  u.rec = rec; u.name = rec.name; rec.unit = u; rec.deadT = null; u.protT = B.t + 2.5; u.state = 'pos';
  u.smokes = rec.cls === 'lead' ? 1 : 0; u.gren = rec.cls === 'rifle' || rec.cls === 'lead' ? 1 : 0; u.kits = 0; u.nvg = true;
  const g = mSquadFor(rec.team); g.members = g.members.filter((m) => m.alive); g.members.push(u); u.squad = g;
  return u;
}
function removeUnit(u) {
  const i = units.indexOf(u); if (i >= 0) units.splice(i, 1);
  if (u.laser) { scene.remove(u.laser.l); scene.remove(u.laser.dot); u.laser = null; }
  if (u.chute) { scene.remove(u.chute.mesh); u.chute = null; }
  if (u.spot) { u.spot.used = null; u.spot = null; }
  for (const g of squads) if (g.members.includes(u)) g.members = g.members.filter((m) => m !== u);
  TK.h.delete(u); TK.r.delete(u);
}
// --- построение матча (вызывается из startBattle) ---
function buildMatch() {
  const cfg = Object.assign({ mode: 'tdm', map: 'village', n: 5, diff: 1, goal: 0, time: 0, level: null, weapon: 'ak' }, S.match || {});
  if (cfg.mode === 'adv') return buildAdv(cfg);
  const A0 = ARENAS[cfg.map] || ARENAS.village, sw = Math.random() < 0.5;
  const A = Object.assign({}, A0, { sp: sw ? { h: A0.sp.r, r: A0.sp.h } : A0.sp });   // стороны меняются от матча к матчу
  const n = clamp(cfg.n | 0, 2, 10);
  cfg.diff = clamp(cfg.diff | 0, 0, 3);
  const M = B.match = { cfg, A, mode: MMODES[cfg.mode] ? cfg.mode : 'tdm', n, goal: 0, time: 0, tLeft: 0, score: { h: 0, r: 0 }, rounds: { h: 0, r: 0 }, round: 1, roundT: 0, phase: 'count', phT: B.t + 4,
    roster: [], streak: 0, bestStreak: 0, multiN: 0, multiT: -9, uavT: -99, strikes: 0, xp: 0, xpLog: {}, pDeadT: null, scoreT: 0, cleanT: 0, caps: 0 };
  M.goal = cfg.goal || (M.mode === 'tdm' ? n * 4 + 2 : M.mode === 'dom' ? 150 : 4);
  M.time = cfg.time || (M.mode === 'elim' ? 120 : 480); M.tLeft = M.time; M.roundT = M.time;
  B.wm = { h: A.sp.h[0], r: A.sp.r[0] };
  B.skill = { [B.side]: DIFFS[Math.max(1, cfg.diff - 1)], [enemyTeam(B.side)]: DIFFS[cfg.diff] };
  const names = BOTNAMES.slice(); for (let i = names.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = names[i]; names[i] = names[j]; names[j] = t; }
  for (const team of ['h', 'r']) {
    const en = A.sp[enemyTeam(team)][1] || A.sp[enemyTeam(team)][0];
    for (let k = 0; k < (n > 5 ? 2 : 1); k++) squads.push({ id: 'm' + team + k, mteam: team, team, name: (team === B.side ? 'Свои' : 'Противник') + (k ? ' 2' : ''), members: [], phase: 'bound', route: [[en[0], en[1]]], wi: 0, turn: 0, smoked: true, tactic: k ? (Math.random() < 0.5 ? 'flankL' : 'flankR') : 'front', order: 'hold' });
    const cnt = n - (team === B.side ? 1 : 0);
    for (let i = 0; i < cnt; i++) { const rec = { name: names.pop() || 'Боец ' + i, team, cls: MCOMP[(i + (team === B.side ? 1 : 0)) % MCOMP.length], k: 0, d: 0, a: 0, hs: 0, sc: 0 }; M.roster.push(rec); spawnRec(rec); }
  }
  M.pRec = { name: 'Вы', team: B.side, cls: 'rifle', k: 0, d: 0, a: 0, hs: 0, sc: 0, isPlayer: true }; M.roster.push(M.pRec);
  mkBounds(A.rect);
  if (M.mode === 'dom') mkMatchPoints(A.pts);
  for (const t of ['h', 'r']) { const s = A.sp[t][1] || A.sp[t][0]; addCrate(s[0] + 2.5, s[1] + 2.5, 0.3, true); }
  B.mspots = buildMatchSpots(A);
  B.alarm = true;
  const p = pickSpawn(B.side);
  return p;
}
function matchLoadout() {
  const M = B.match, id = M.cfg.weapon && WIDX(M.cfg.weapon) >= 0 && !RIFLES[WIDX(M.cfg.weapon)].mounted ? M.cfg.weapon : 'ak';
  B.loadout = [WIDX(id)]; if (M.cfg.second && WIDX(M.cfg.second) >= 0) B.loadout.push(WIDX(M.cfg.second));
  RIFLES.forEach((r) => { TUR[r.id].mags = magDefault(r); TUR[r.id].ammo = r.mag; TUR[r.id].reserve = r.type === 'rocket' ? 0 : null; });
  SS.selectRifle(B.loadout[0]);
  M.load0 = B.loadout.slice(); B.artLeft = 0; updateArtBtn();
  PL.kit = 1; PL.gren = 2; updateGrenBtn(); updateMedBtn(); $('bGren').hidden = false;
  const c = arenaCenter(); P.yaw = faceYaw(c.x - P.x, c.z - P.z); P.pitch = 0;
  PL.protT = B.t + 4;
  document.body.classList.add('match');
  ['bSquad', 'bArt', 'pts'].forEach((id) => { const e = $(id); if (e) e.hidden = true; }); $('bMed').hidden = false;
  MUI.kf.innerHTML = ''; MUI.pop.innerHTML = ''; MUI.dead.hidden = true; MUI.board.hidden = true; MUI.count.hidden = false; $('bArt').hidden = true;
  $('feed').innerHTML = '';
  const lv = M.cfg.level != null ? 'Уровень ' + (M.cfg.level + 1) + (M.cfg.title ? ' «' + M.cfg.title + '»' : '') + ' · ' : '';
  feed(lv + MMODES[M.mode] + ' · ' + M.A.name + ' · ' + M.n + '×' + M.n + ' · противник: ' + DIFFS[M.cfg.diff].n + '. ' + (M.mode === 'tdm' ? 'Команда, первой набравшая ' + M.goal + ' убийств, побеждает.' : M.mode === 'dom' ? 'Держите точки А, Б, В: каждая приносит очки. До ' + M.goal + ' очков.' : 'Раунды без возрождения. До ' + M.goal + ' побед.'), 'me');
}
function respawnPlayer() {
  const M = B.match, p = pickSpawn(B.side), c = arenaCenter();
  P.x = p.x; P.z = p.z; P.yaw = faceYaw(c.x - p.x, c.z - p.z); P.pitch = 0; P.stance = 0; P.eye = 1.62; P.jy = 0; P.vy = 0; P.vault = null; P.lean = 0;
  PL.alive = true; PL.hp = 100; woundsReset(); PL.downed = false; PL.revives = 0; PL.protT = B.t + 3; PL.lastHit = -99;
  HOOK.dead = false; HOOK.speedMul = 1; HOOK.camRoll = 0; HOOK.camDY = 0; B.spect = false; B.deadT = 0; B.diedShown = false; B.dmgA = 0;
  B.loadout = M.load0.slice(); PL.kit = Math.max(PL.kit, 1); updateMedBtn();
  RIFLES.forEach((r) => { const t = TUR[r.id]; if (t.mags != null) t.mags = magDefault(r); t.ammo = r.mag; });
  PL.gren = 2; PL.bags = bagsMax(); updateGrenBtn(); SS.selectRifle(B.loadout[0]); SS.setAim('hip'); SS.updateWeaponUI();
  M.pDeadT = null; M.specU = null; MUI.dead.hidden = true; MUI.board.hidden = true;
}
// --- убийства, очки, серии ---
function creditKill(v) {
  const M = B.match; if (!M) return null;
  const vr = v.isPlayer ? M.pRec : v.rec; if (!vr) return null;
  const ka = v.lastAtk || null, kr = ka ? (ka.isPlayer ? M.pRec : ka.rec) : null;
  vr.d++;
  const head = v.lastZone === 'head', weap = v.lastWeap || '';
  let tk = false;
  if (kr && kr !== vr) {
    if (kr.team !== vr.team) { kr.k++; kr.sc += 100 + (head ? 50 : 0); if (head) kr.hs++; if (M.mode === 'tdm') M.score[kr.team]++; }
    else { tk = true; kr.sc -= 100; }
  }
  if (!v.isPlayer && v.plHitT && B.t - v.plHitT < 6 && kr !== M.pRec && vr.team !== B.side) { M.pRec.a++; M.pRec.sc += 40; xpGain(40, 'Помощь'); }
  addKF(kr, vr, weap, head, tk);
  if (kr === M.pRec && vr.team !== B.side) {
    B.kills++; HM.t = 0.45; HM.kind = 'kill';
    xpGain(head ? 150 : 100, head ? 'В голову' : 'Убийство');
    if (B.t - M.multiT < 4.5) M.multiN++; else M.multiN = 1; M.multiT = B.t;
    if (M.multiN >= 2) xpGain(50 * (M.multiN - 1), M.multiN === 2 ? 'Двойное убийство' : M.multiN === 3 ? 'Тройное убийство' : M.multiN === 4 ? 'Четыре подряд' : 'Мясорубка');
    M.streak++; M.bestStreak = Math.max(M.bestStreak, M.streak);
    if (M.streak === 3) { M.uavT = B.t + 18; mPop('Серия 3 · БПЛА: противник на карте 18 с', 'st'); }
    if (M.streak === 5 || M.streak === 8 || M.streak === 12) { M.strikes++; mPop('Серия ' + M.streak + ' · Миномётный удар готов — кнопка «УДАР»', 'st'); }
  }
  if (tk && kr === M.pRec) mPop('Вы убили своего! −100', 'bad');
  if (v.isPlayer && ka && ka !== PL && ka.pos) P.yaw = faceYaw(ka.pos.x - P.x, ka.pos.z - P.z);
  return { vr, ka, kr, weap };
}
function matchKill(v) {
  const M = B.match; if (!M) return;
  const c = creditKill(v); if (!c) return;
  c.vr.deadT = B.t;
  if (v.isPlayer) {
    M.streak = 0; M.pDeadT = B.t; M.specU = null; M.killer = c.kr && c.kr !== c.vr ? c.kr.name : null; M.kWeap = c.weap; M.kDist = c.ka && c.ka !== PL && c.ka.pos ? Math.round(c.ka.pos.distanceTo(PL.pos)) : 0;
  }
}
function matchStrike() {
  const M = B.match; if (!M || !PL.alive || M.strikes <= 0) return;
  const pt = AIM.mode === 'bino' && LRF.pt && LRF.t > 0 ? LRF.pt.clone() : laserPoint();
  if (!pt) { feed('Удар: наведите прицел на землю'); return; }
  if (pt.distanceTo(PL.pos) < 25) { feed('Удар: слишком близко к вам', 'bad'); return; }
  M.strikes--; showLaser(pt);
  callArtillery(pt, 5, 9, B.side, 4.5, 1.7, true, 'mortar');
  feed('Миномёт: 5 мин по точке ' + Math.round(pt.distanceTo(PL.pos)) + ' м, подлёт 4 с', 'me');
}
// --- ход матча ---
function matchTick(dt) {
  const M = B.match; if (!M || B.over) return;
  const me = B.side, foe = enemyTeam(me);
  if (M.phase === 'count' || M.phase === 'roundEnd') {
    for (const u of units) if (u.alive) { u.orderT = Math.max(u.orderT || 0, B.t + 0.5); if (u.state === 'move') { u.state = 'pos'; u.dest = null; } u.target = null; }
    HOOK.speedMul = 0.001;
    if (M.phase === 'count') { const s = Math.ceil(M.phT - B.t); MUI.count.hidden = false; MUI.count.textContent = s > 0 ? String(s) : 'БОЙ!'; if (B.t >= M.phT) { M.phase = 'live'; MUI.count.textContent = 'БОЙ!'; setTimeout(() => { if (B.match && B.match.phase === 'live') MUI.count.hidden = true; }, 900); for (const u of units) u.orderT = 0; HOOK.speedMul = 1; } }
    else if (B.t >= M.phT) newRound();
    return;
  }
  if (M.mode === 'adv') { advTick(dt); return; }
  // время
  if (M.mode === 'elim') M.roundT -= dt; else M.tLeft -= dt;
  // возрождение
  if (M.mode !== 'elim') {
    for (const r of M.roster) if (!r.isPlayer && (!r.unit || !r.unit.alive) && r.deadT != null && B.t - r.deadT > 5.5) spawnRec(r);
    if (!PL.alive && M.pDeadT != null && B.t - M.pDeadT > 4.5) respawnPlayer();
  }
  // «Ликвидация»: после гибели — камера за живым союзником
  if (M.mode === 'elim' && !PL.alive && M.pDeadT != null && B.t - M.pDeadT > 2.5) {
    let a = M.specU && M.specU.alive ? M.specU : null;
    if (!a) { a = units.find((u) => u.alive && u.team === me) || null; M.specU = a; }
    if (a) {
      B.spect = true; HOOK.camRoll = 0; HOOK.camDY = 0; P.eye = 2.5;
      P.yaw += angDiff(a.yaw, P.yaw) * Math.min(1, dt * 3); P.pitch = lerp(P.pitch, -0.12, Math.min(1, dt * 3));
      P.x = a.pos.x + Math.sin(P.yaw) * 3.2; P.z = a.pos.z + Math.cos(P.yaw) * 3.2;
    }
  }
  // восстановление здоровья вне боя
  for (const u of units) if (u.alive && u.hp < 100 && B.t - (u.hitT || -99) > 5) u.hp = Math.min(100, u.hp + 12 * dt);
  if (PL.alive && PL.hp < 100 && B.t - PL.lastHit > 5) PL.hp = Math.min(100, PL.hp + 14 * dt);
  // БПЛА: противник на карте
  if (M.uavT > B.t && (M.uavAcc = (M.uavAcc || 0) + dt) > 0.5) { M.uavAcc = 0; for (const u of units) if (u.alive && u.team === foe) share(me, u, null); }
  // захват точек
  if (M.mode === 'dom' && B.pts) {
    for (const p of B.pts) {
      let nh = 0, nr = 0;
      for (const u of units) if (u.alive && Math.abs(u.pos.x - p.pos.x) < 15 && Math.abs(u.pos.z - p.pos.z) < 15) { if (u.team === 'h') nh++; else nr++; }
      const plIn = PL.alive && Math.hypot(PL.pos.x - p.pos.x, PL.pos.z - p.pos.z) < 15; if (plIn) { if (PL.team === 'h') nh++; else nr++; }
      const old = p.own;
      if (nh && !nr) p.cap = Math.min(100, p.cap + dt * 14 * Math.min(3, nh)); else if (nr && !nh) p.cap = Math.max(-100, p.cap - dt * 14 * Math.min(3, nr));
      p.own = p.cap >= 100 ? 'h' : p.cap <= -100 ? 'r' : old === 'h' && p.cap > 0 ? 'h' : old === 'r' && p.cap < 0 ? 'r' : null; p.contested = !!(nh && nr);
      if (p.own !== old && p.own) { addKF(null, { name: 'Точка ' + p.n, team: p.own }, p.own === me ? 'захвачена' : 'потеряна', false, false); if (p.own === me && plIn) { M.caps++; M.pRec.sc += 150; xpGain(150, 'Захват точки ' + p.n); } }
      const k = Math.abs(p.cap) / 100, col = p.cap > 0 ? [0.35, 0.6, 1] : p.cap < 0 ? [1, 0.32, 0.25] : [0.75, 0.75, 0.75];
      p.flagM.color.setRGB(lerp(0.75, col[0], k), lerp(0.75, col[1], k), lerp(0.75, col[2], k));
    }
    if ((M.scoreT += dt) >= 2) { M.scoreT = 0; for (const p of B.pts) if (p.own) M.score[p.own]++; }
  }
  // раунды «Ликвидации»
  if (M.mode === 'elim') {
    const aliveH = units.filter((u) => u.alive && u.team === 'h').length + (PL.alive && PL.team === 'h' ? 1 : 0), aliveR = units.filter((u) => u.alive && u.team === 'r').length + (PL.alive && PL.team === 'r' ? 1 : 0);
    let w = null; if (!aliveH || !aliveR) w = aliveH ? 'h' : aliveR ? 'r' : 'draw'; else if (M.roundT <= 0) w = aliveH > aliveR ? 'h' : aliveR > aliveH ? 'r' : 'draw';
    if (w) {
      if (w !== 'draw') M.rounds[w]++;
      const txt = w === 'draw' ? 'Раунд ' + M.round + ': ничья' : 'Раунд ' + M.round + ' — ' + (w === me ? 'ВАШ' : 'за противником');
      mPop(txt, w === me ? 'st' : 'bad'); if (w === me) xpGain(PL.alive ? 150 : 100, 'Раунд выигран');
      if (M.rounds[w] >= M.goal) { matchEnd(w); return; }
      M.phase = 'roundEnd'; M.phT = B.t + 4; MUI.count.hidden = false; MUI.count.textContent = txt;
      return;
    }
  }
  // конец матча
  if (M.mode !== 'elim') {
    const wS = M.score.h >= M.goal ? 'h' : M.score.r >= M.goal ? 'r' : null;
    if (wS) { matchEnd(wS); return; }
    if (M.tLeft <= 0) { matchEnd(M.score.h > M.score.r ? 'h' : M.score.r > M.score.h ? 'r' : 'draw'); return; }
  }
  // уборка тел и трофеев
  if ((M.cleanT += dt) > 1) {
    M.cleanT = 0;
    for (const u of units.slice()) if (!u.alive && u.rec && u.rec.unit !== u && B.t - (u.downT || 0) > 12) removeUnit(u);
    while (drops.length > 10) { const d0 = drops.shift(); scene.remove(d0.mesh); }
  }
}
function newRound() {
  const M = B.match;
  M.round++; M.roundT = M.time; M.phase = 'count'; M.phT = B.t + 3.5; M.uavT = -99;
  for (const u of units.slice()) removeUnit(u);
  for (const g of squads) if (g.mteam) g.members = [];
  while (drops.length) { const d0 = drops.shift(); scene.remove(d0.mesh); }
  for (const r of M.roster) if (!r.isPlayer) spawnRec(r);
  respawnPlayer(); grenades.forEach((g) => scene.remove(g.mesh)); grenades.length = 0;
  mPop('Раунд ' + M.round, 'st');
}
function matchEnd(w) {
  const M = B.match; if (B.over) return;
  B.over = true; HOOK.over = true; M.phase = 'end'; M.winner = w;
  const me = B.side, won = w === me, draw = w === 'draw';
  const rec = M.pRec, kd = rec.k / Math.max(1, rec.d);
  const best = M.roster.slice().sort((a, b) => b.sc - a.sc)[0], mvp = best === rec;
  const res = { won, draw, kills: rec.k, deaths: rec.d, assists: rec.a, hs: rec.hs, xp: M.xp, xpLog: M.xpLog, kd, mvp, level: M.cfg.level, mode: M.mode, map: M.cfg.map, streak: M.bestStreak };
  const fin = window.MATCHUI ? window.MATCHUI.finish(res) : { xp: M.xp, lines: [] };
  const sc = M.mode === 'elim' ? M.rounds : M.score;
  $('endE').textContent = MMODES[M.mode] + ' · ' + M.A.name;
  $('endT').textContent = draw ? 'Ничья' : won ? 'Победа' : 'Поражение';
  let h = '<div class="mres"><div class="msc"><span class="fr">ЗЕЛЁНЫЕ ' + sc.h + '</span> : <span class="en">' + sc.r + ' СЕРЫЕ</span></div>';
  h += '<div class="mcol"><div class="mst">Убийства <b>' + rec.k + '</b> · Смерти <b>' + rec.d + '</b> · Помощь <b>' + rec.a + '</b> · В голову <b>' + rec.hs + '</b> · Серия <b>' + M.bestStreak + '</b></div>';
  h += '<div class="mst">Лучший в матче: <b>' + best.name + '</b> (' + best.sc + ' очков)' + (mvp ? ' — это вы!' : '') + '</div>';
  if (fin.stars != null && M.cfg.level != null) h += '<div class="mstars">' + '★'.repeat(fin.stars) + '<i>' + '★'.repeat(3 - fin.stars) + '</i></div><div class="mst small">★ победа · ★★ и соотношение У/С не ниже 1,5 · ★★★ и лучший в матче</div>';
  h += '</div><div class="mcol">';
  if (fin.lines) h += '<div class="mxp">' + fin.lines.map((l) => '<div><span>' + l[0] + '</span><b>+' + l[1] + '</b></div>').join('') + '<div class="tot"><span>Опыт за матч</span><b>+' + fin.xp + '</b></div></div>';
  if (fin.after) h += '<div class="mlvl">Уровень <b>' + fin.after.L + '</b> · ' + fin.rank + '<div class="mpbar"><i style="width:' + Math.round(fin.after.cur / fin.after.need * 100) + '%"></i></div>' + fin.after.cur + ' / ' + fin.after.need + ' опыта до следующего уровня</div>';
  if (fin.levelUp) h += '<div class="mup">НОВЫЙ УРОВЕНЬ: ' + fin.after.L + ' — ' + fin.rank + '!</div>';
  if (fin.unlocks && fin.unlocks.length) h += '<div class="mup">Открыто: ' + fin.unlocks.join(', ') + '</div>';
  h += '</div></div>';
  $('endP').innerHTML = h;
  $('endWatch').hidden = true; { const tk = $('endTake'); if (tk) tk.hidden = true; }
  const nx = $('endNext'); if (nx) { const nl = M.cfg.level != null && won && window.MATCHUI && M.cfg.level + 1 < window.MATCHUI.levels.length; nx.hidden = !nl; nx.textContent = 'Уровень ' + ((M.cfg.level || 0) + 2) + ' →'; }
  $('endAgain').textContent = won || draw ? 'Ещё матч' : 'Реванш'; $('endAgain').hidden = false;
  MUI.count.hidden = true; MUI.dead.hidden = true; $('bArt').hidden = true; MUI.dep.hidden = true; MUI.give.hidden = true; if (MUI.sqr) MUI.sqr.hidden = true;
  if (M.mode === 'adv') $('endAgain').textContent = 'Ещё бой';
  if (!PL.alive) { PL.alive = true; HOOK.dead = false; }
  setTimeout(() => { $('endScr').hidden = false; try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }, 1600);
}
function matchHud() {
  const M = B.match; if (!M) return;
  if (M.mode === 'adv') { advHud(); return; }
  const me = B.side, foe = enemyTeam(me), sc = M.mode === 'elim' ? M.rounds : M.score;
  $('bH').textContent = sc[me]; $('bR').textContent = sc[foe];
  const tt = Math.max(0, M.mode === 'elim' ? M.roundT : M.tLeft), vs = $('bbar').querySelector('.vs');
  if (vs) vs.textContent = Math.floor(tt / 60) + ':' + String(Math.floor(tt % 60)).padStart(2, '0');
  const ob = $('obj');
  if (ob) {
    let t = MMODES[M.mode] + ' · ';
    if (M.mode === 'tdm') t += 'до ' + M.goal + ' убийств';
    else if (M.mode === 'dom') t += 'до ' + M.goal + ' очков · ' + B.pts.map((p) => '<b class="' + (p.own ? (p.own === me ? 'fr' : 'en') : 'nn') + (p.contested ? ' c' : '') + '">' + p.n + '</b>').join(' ');
    else t += 'раунд ' + M.round + ' · до ' + M.goal + ' побед · в живых: ' + (units.filter((u) => u.alive && u.team === me).length + (PL.alive ? 1 : 0)) + ' против ' + units.filter((u) => u.alive && u.team === foe).length;
    t += ' · вы: ' + M.pRec.k + '/' + M.pRec.d + (M.streak >= 2 ? ' · серия ' + M.streak : '');
    ob.innerHTML = t;
  }
  $('bArt').hidden = !(M.strikes > 0 && PL.alive && !B.over); if (M.strikes > 0) { $('artTxt').textContent = 'УДАР ×' + M.strikes; $('bArt').disabled = false; }
  if (!PL.alive && M.pDeadT != null && !B.over) {
    MUI.dead.hidden = false;
    const left = Math.max(0, 4.5 - (B.t - M.pDeadT));
    MUI.dead.innerHTML = '<div class="dt">ВЫ УБИТЫ</div>' + (M.killer ? '<div class="dk">' + M.killer + (M.kWeap ? ' · ' + M.kWeap : '') + (M.kDist ? ' · ' + M.kDist + ' м' : '') + '</div>' : '') + '<div class="dr">' + (M.mode === 'elim' ? 'Ждите следующего раунда' : 'Возрождение через ' + Math.ceil(left)) + '</div>';
  } else MUI.dead.hidden = true;
  const r = M.A.rect, near = PL.alive && (P.x - r[0] < 6 || r[2] - P.x < 6 || P.z - r[1] < 6 || r[3] - P.z < 6);
  MUI.edge.hidden = !near; if (near) MUI.edge.textContent = 'ГРАНИЦА ЗОНЫ БОЯ';
  if (!MUI.board.hidden) drawBoard();
}
// ===== «Наступление»: цепочка из 5 точек, тикеты, раненые и санитары, высадка на точках и точке сбора =====
const ADV_SEC = {
  south: { name: 'Высота 112 — Переправа', rect: [-270, -905, 480, 468],
    pts: [['А', 'Деревня', -40, 295], ['Б', 'Высота 112', 0, 22], ['В', 'Посадка', 266, -150], ['Г', 'Курган', 330, -598], ['Д', 'Переправа', 20, -705]],
    base: { h: [-30, 432], r: [0, -872] } },
  north: { name: 'Переправа — Опорник', rect: [-390, -2140, 430, -815],
    pts: [['А', 'Курганы', -160, -982], ['Б', 'Поле', 60, -1250], ['В', 'Лесополоса', 30, -1548], ['Г', 'Балка', 152, -1760], ['Д', 'Опорник', -8, -1990]],
    base: { h: [0, -842], r: [0, -2112] } },
};
const ADV_ROLES = {
  rifle:  { n: 'Стрелок', w: { h: ['ak'], r: ['m4'] }, gren: 3, kits: 2, txt: 'Автомат (или открытый в «Матчах»), 3 гранаты, 2 бинта. Основа отделения.' },
  mg:     { n: 'Пулемётчик', w: { h: ['pkm'], r: ['pkm'] }, gren: 1, kits: 1, txt: 'ПКМ: прижимать противника огнём и прикрывать перебежки своих.' },
  medic:  { n: 'Санитар', w: { h: ['ak'], r: ['m4'] }, gren: 1, kits: 8, txt: '8 аптечек. Подойдите вплотную к тяжело раненому своему и жмите «АПТЕЧКА» — он встанет в строй, а тикет сохранится.' },
  rpg:    { n: 'Гранатомётчик', w: { h: ['rpg', 'ak'], r: ['rpg', 'm4'] }, gren: 1, kits: 1, rockets: 4, txt: 'РПГ-7В с пятью фугасами — по укрытиям и группам — и автомат.' },
  sniper: { n: 'Снайпер', w: { h: ['svd'], r: ['m24'] }, gren: 0, kits: 1, txt: 'Снайперская винтовка с оптикой: выбивайте пулемётчиков и командиров издалека.' },
  driver: { n: 'Мехвод', w: { h: ['ak'], r: ['m4'] }, gren: 1, kits: 1, txt: 'Высаживаетесь за рулём своей машины на базе (БМП, БТР или «Тигр»). Ремкомплект: «ЕЩЁ» → «РЕМОНТ» рядом с повреждённой машиной.' },
  lead:   { n: 'Командир отделения', w: { h: ['ak', 'rpgs'], r: ['m4', 'rpgs'] }, gren: 2, kits: 2, txt: 'Автомат и дымовой РПГ. «ЕЩЁ» → «СБОР» ставит точку сбора, где высаживается ваше отделение; «ОТДЕЛЕНИЕ» — приказы; раз в 2,5 минуты — миномётный удар.' },
};
HOOK.advRoles = ADV_ROLES;
const ADV_COMP = ['lead', 'medic', 'rifle', 'mg', 'rifle', 'rpg', 'rifle', 'sniper'];
const ADV_AR = 28, ADV_RATE = 2.4, ADV_RESP = 10, ADV_BOTRESP = 12;
const plBleed = () => (ADVM() ? 60 : 25);
const baseV = (team) => { const b = B.wm[team]; return new V3(b[0], terrainH(b[0], b[1]), b[1]); };
function foeNear(team, p, r) {
  for (const u of units) if (u.alive && u.team !== team && Math.abs(u.pos.x - p.x) < r && Math.abs(u.pos.z - p.z) < r && Math.hypot(u.pos.x - p.x, u.pos.z - p.z) < r) return true;
  return PL.alive && !PL.downed && PL.team !== team && Math.hypot(PL.pos.x - p.x, PL.pos.z - p.z) < r;
}
function advFronts() {
  const M = B.match, P_ = B.pts, n = P_.length;
  let ah = 0; while (ah < n && P_[ah].own === 'h') ah++;
  let ar = n - 1; while (ar >= 0 && P_[ar].own === 'r') ar--;
  M.F = { att: { h: ah < n ? ah : -1, r: ar >= 0 ? ar : -1 }, def: { h: ah - 1, r: ar + 1 < n ? ar + 1 : -1 } };
  return M.F;
}
// точка для отделения: атакующие — следующая по цепочке, обороняющие — своя передняя; атакующие поблизости помогают удержать свою, если её берут
function advContact(c, team, r) { for (const q of TK[team].values()) if (B.t - q.t < 6 && Math.abs(q.pos.x - c.x) < r && Math.abs(q.pos.z - c.z) < r) return true; return false; }
function advPick(g, team, c) {
  const F = B.match.F || advFronts(), P_ = B.pts, ai = F.att[team], di = F.def[team];
  let i = ai >= 0 ? ai : di;
  // оборона: держит свою переднюю точку, пока ей что-то грозит (и ещё 40 с после); в затишье помогает атаке
  if (g.advRole === 'def' && di >= 0) { const d = P_[di]; if (d.contested || Math.abs(d.cap) < 100 || advContact(d.pos, team, 130)) g.defHold = B.t + 40; if ((g.defHold || 0) > B.t || ai < 0) i = di; }
  if (g.advRole !== 'def' && di >= 0) { const d = P_[di], enemyOn = team === 'h' ? d.nr > 0 : d.nh > 0; if ((enemyOn || Math.abs(d.cap) < 100) && Math.hypot(c.x - d.pos.x, c.z - d.pos.z) < 260) i = di; }
  return P_[Math.max(0, i)];
}
function spawnAround(anchor, team, r0, r1) {
  const bs = B.wm[team], bx = bs[0] - anchor.x, bz = bs[1] - anchor.z, bl = Math.hypot(bx, bz);
  for (let k = 0; k < 14; k++) {
    const d = rnd(r0, r1), a = bl > 1 ? gauss() * 0.8 : Math.random() * TAU, ca = Math.cos(a), sa = Math.sin(a);
    const dx = bl > 1 ? (bx * ca - bz * sa) / bl : ca, dz = bl > 1 ? (bx * sa + bz * ca) / bl : sa;
    const x = anchor.x + dx * d, z = anchor.z + dz * d;
    if (!inArena({ x, z }, 4) || Math.abs(z - SS.riverZ(x)) < 20) continue;
    if (SOLID.some((s) => { const a2 = (x - s.c.x) * s.u.x + (z - s.c.z) * s.u.z, b2 = (x - s.c.x) * s.n.x + (z - s.c.z) * s.n.z; return Math.abs(a2) < s.hx + 0.7 && Math.abs(b2) < s.hz + 0.7; })) continue;
    return new V3(x, terrainH(x, z), z);
  }
  return new V3(anchor.x, terrainH(anchor.x, anchor.z), anchor.z);
}
// куда можно высадиться: база всегда; своя точка, если на ней нет боя; точка сбора командира (только отделению игрока)
function advSpawnOpts(team, forPlayer) {
  const M = B.match, out = [{ id: 'base', name: 'База', pos: baseV(team), ok: true }];
  for (const p of B.pts) if (p.own === team) {
    const bad = Math.abs(p.cap) < 100 || p.contested || foeNear(team, p.pos, 65);
    out.push({ id: 'p' + p.i, name: p.n + ' · ' + p.name, pos: p.pos, i: p.i, ok: !bad, why: bad ? 'идёт бой' : '' });
  }
  if (M.fob && team === B.side) { const bad = foeNear(team, M.fob.pos, 40); out.push({ id: 'fob', name: 'ФОБ', pos: M.fob.pos, ok: !bad, why: bad ? 'противник рядом' : '' }); }
  if (forPlayer && M.rally && team === B.side) { const bad = foeNear(team, M.rally.pos, 25); out.push({ id: 'rally', name: 'Точка сбора', pos: M.rally.pos, ok: !bad, why: bad ? 'противник рядом' : '' }); }
  return out;
}
function advAttPos(team) { const F = B.match.F, i = F.att[team] >= 0 ? F.att[team] : F.def[team]; return i >= 0 ? B.pts[i].pos : arenaCenter(); }
function advSpawnRec(rec, start) {
  const M = B.match, team = rec.team;
  let anchor = null, r0 = 0, r1 = 16;
  const mg = rec.sq && rec.sq.motor ? rec.sq : null;
  if (mg && (start || mg.ms === 'load' || mg.ms === 'rtb') && VEH.some((v) => v.alive && v.team === team && v.slot === 0)) { anchor = baseV(team); r0 = 5; r1 = 14; }   // мотострелки — на базе, к своему БТР
  if (!anchor && !start && rec.sq && rec.sq === PL.squad && M.rally && !foeNear(team, M.rally.pos, 25) && Math.random() < 0.85) { anchor = M.rally.pos; r0 = 1.5; r1 = 6; }
  if (!anchor && !start && M.fob && team === B.side && !foeNear(team, M.fob.pos, 40) && Math.random() < 0.4) { anchor = M.fob.pos; r0 = 3; r1 = 12; }
  if (!anchor) {
    const pts = advSpawnOpts(team, false).filter((o) => o.i != null && o.ok).sort((a, b) => (team === 'h' ? b.i - a.i : a.i - b.i));
    if (pts.length) { const o = pts[Math.random() < (start ? 1 : 0.72) ? 0 : Math.min(1, pts.length - 1)]; anchor = o.pos; r0 = 10; r1 = 32; }
    else anchor = baseV(team);
  }
  const p = spawnAround(anchor, team, r0, r1), tg = advAttPos(team);
  const u = makeUnit(team, rec.cls, p, faceYaw(tg.x - p.x, tg.z - p.z));
  u.rec = rec; u.name = rec.name; rec.unit = u; rec.deadT = null; u.protT = B.t + 2.5; u.state = 'pos';
  u.smokes = rec.cls === 'lead' ? 2 : rec.cls === 'medic' ? 1 : 0; u.gren = rec.cls === 'rifle' || rec.cls === 'lead' ? 2 : 1; u.kits = rec.cls === 'medic' ? 6 : 1; u.nvg = true;
  const g = rec.sq; g.members = g.members.filter((m) => m.alive || (m.down && !m.dead && !m.evac)); g.members.push(u); u.squad = g;
  return u;
}
// --- точки сбора (рюкзак с антенной) и базы ---
const rallyGeo = merge([BX(0.42, 0.5, 0.26, 0, 0.25, 0, 0x4a5236), BX(0.36, 0.16, 0.2, 0, 0.58, 0.02, 0x3c4330), CY(0.008, 0.008, 1.1, 0.14, 1.05, -0.06, 0x222222), BX(0.3, 0.18, 0.02, 0.29, 1.5, -0.06, 0x3a7bd5)]);
function advBaseMarks(S0) {
  for (const t of ['h', 'r']) {
    const b = S0.base[t], gy = terrainH(b[0], b[1]), gr = new THREE.Group(); gr.position.set(b[0], gy, b[1]);
    gr.add(new THREE.Mesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x555a5e })));
    const fm = new THREE.MeshLambertMaterial({ color: t === B.side ? 0x3a7bd5 : 0xd5402e, emissive: t === B.side ? 0x0a1830 : 0x300a06 }); gr.add(new THREE.Mesh(flagGeo, fm));
    const tent = new THREE.Mesh(merge([BX(4.2, 2.0, 3.2, 3.5, 1.0, 2.5, 0x55603f), BX(4.4, 0.2, 3.4, 3.5, 2.05, 2.5, 0x4a5337)]), lamV); gr.add(tent);
    scene.add(gr); ptsMeshes.push(gr);
    addCrate(b[0] - 3, b[1] + (t === 'h' ? 3 : -3), 0.2, true);
  }
}
function placeRally() {
  const M = B.match; if (!ADVM() || !PL.alive || PL.downed || M.role !== 'lead' || B.over) return;
  if (B.t < M.rallyT) { feed('Точка сбора: ещё ' + Math.ceil(M.rallyT - B.t) + ' с', 'bad'); return; }
  if (foeNear(B.side, PL.pos, 30)) { feed('Рядом противник — точку сбора не поставить', 'bad'); return; }
  const bs = B.wm[B.side]; if (Math.hypot(PL.pos.x - bs[0], PL.pos.z - bs[1]) < 120) { feed('Слишком близко к базе — ставьте ближе к фронту', 'bad'); return; }
  killRally(null);
  const x = PL.pos.x + Math.sin(P.yaw) * 0.9, z = PL.pos.z + Math.cos(P.yaw) * 0.9, m = new THREE.Mesh(rallyGeo, lamV);
  m.position.set(x, terrainH(x, z) + (HOOK.climbY ? climbY(x, z) : 0), z); m.rotation.y = P.yaw; scene.add(m);
  M.rally = { pos: m.position.clone(), mesh: m, t: B.t }; M.rallyT = B.t + 60;
  feed('Точка сбора поставлена: отделение и вы будете высаживаться здесь', 'me'); xpGain(20, 'Точка сбора');
}
function killRally(msg) { const M = B.match; if (!M || !M.rally) return; scene.remove(M.rally.mesh); M.rally = null; if (msg) feed(msg, 'bad'); }
// --- инженерные работы: стенка из мешков (любой боец) и ФОБ (командир в «Наступлении») ---
const BUILT = { n0: -1, covers: [], solids: [], meshes: [] };
const bagsMax = () => (B.match ? (B.match.role === 'lead' ? 3 : 2) : 3);
function canDig(msgOk) {
  if (!B.active || !PL.alive || PL.downed || B.over || PL.robot) return false;
  if (B.match && (!ADVM() || B.match.phase !== 'live')) { if (msgOk) feed('В этом режиме окопаться нельзя', 'bad'); return false; }
  return true;
}
function digSpot(dist, halfLen) {
  const x = P.x - Math.sin(P.yaw) * dist, z = P.z - Math.cos(P.yaw) * dist, ux = Math.cos(P.yaw), uz = -Math.sin(P.yaw);
  const hs = [-halfLen, 0, halfLen].map((o) => terrainH(x + ux * o, z + uz * o)), gy = Math.min(...hs);
  if (Math.max(...hs) - gy > 0.6) return { bad: 'Слишком крутой склон' };
  if (B.match && !inArena({ x, z }, 2)) return { bad: 'Здесь нельзя строить' };
  if (SS.riverZ && Math.abs(z - SS.riverZ(x)) < 8) return { bad: 'Слишком близко к воде' };
  if (HOOK.climbY && climbY(x, z) > 0.3) return { bad: 'Здесь нельзя строить' };
  for (const cv of covers) if (cv.struct && Math.abs(cv.c.x - x) < 4 && Math.abs(cv.c.z - z) < 4 && Math.hypot(cv.c.x - x, cv.c.z - z) < 2.6) return { bad: 'Мешает другое укрытие' };
  for (const u of units) if (u.alive && Math.abs(u.pos.x - x) < 2 && Math.abs(u.pos.z - z) < 2 && Math.hypot(u.pos.x - x, u.pos.z - z) < 1.6) return { bad: 'Мешает боец' };
  return { x, z, gy };
}
function bagWall(x, z, ang, len, h, gy) {
  if (BUILT.n0 < 0) BUILT.n0 = nBags;
  const s0 = SOLID.length, cv = wallCover(x, z, ang, len, 0.5, h, { bags: true, gy });
  BUILT.covers.push(cv); SG.dirty = true; for (let i = s0; i < SOLID.length; i++) BUILT.solids.push(SOLID[i]);
  bagMesh.count = nBags; bagMesh.instanceMatrix.needsUpdate = true;
  // места для ИИ по обе стороны стенки: сторона, обращённая к базе команды, — её
  const hb = B.wm && B.wm.h ? B.wm.h : [x, z + 100];
  const toH = Math.sign((hb[0] - x) * cv.n.x + (hb[1] - z) * cv.n.z) || 1;
  for (const sd of [1, -1]) for (const o of [-len * 0.3, 0, len * 0.3]) {
    const px = x + cv.u.x * o + cv.n.x * sd * 0.95, pz = z + cv.u.z * o + cv.n.z * sd * 0.95;
    cv.pts[sd === toH ? 'h' : 'r'].push({ pos: new V3(px, terrainH(px, pz), pz), yaw: faceYaw(-cv.n.x * sd, -cv.n.z * sd), used: null });
  }
  return cv;
}
HOOK.build = function () {
  if (!canDig(true)) return;
  if (PL.bags == null) PL.bags = bagsMax();
  if (PL.bags <= 0) { feed('Мешки кончились — пополнитесь у ящика или после возрождения', 'bad'); return; }
  const sp = digSpot(1.7, 1.25); if (sp.bad) { feed(sp.bad, 'bad'); return; }
  const x0 = P.x, z0 = P.z, yaw = P.yaw;
  const ok = SS.startAction('dig', 4.5, () => {
    if (!canDig(false)) return;
    if (Math.hypot(P.x - x0, P.z - z0) > 1.2) { feed('Работа прервана: вы отошли', 'bad'); return; }
    const sp2 = digSpot(1.7, 1.25); if (sp2.bad) { feed(sp2.bad, 'bad'); return; }
    bagWall(sp2.x, sp2.z, yaw, 2.4, 1.0, sp2.gy); PL.bags--;
    feed('Стенка из мешков готова (осталось ' + PL.bags + '). Сидя за ней — упор для стрельбы', 'me');
    if (B.match) xpGain(5, 'Укрытие');
  }, 0.97);
  if (ok) feed('Окапываюсь… (не двигайтесь)', 'me');
};
// лопатка: окоп — яма в земле с земляным бруствером. Стоя видно и можно стрелять поверх, сидя — скрыт полностью.
// Повторное нажатие в окопе удлиняет его в ту сторону, куда смотрит боец (ход сообщения). Сил — на 4 участка за бой
function pitBad(x, z, a, hl, hw, me) {
  const ux = Math.cos(a), uz = -Math.sin(a), nx = Math.sin(a), nz = Math.cos(a), pt = (l, w) => [x + ux * l + nx * w, z + uz * l + nz * w];
  let lo = 1e9, hi = -1e9;
  for (const l of [-hl - 0.6, 0, hl + 0.6]) for (const w of [-hw - 0.6, 0, hw + 0.6]) {
    const [qx, qz] = pt(l, w), h = terrainG(qx, qz); lo = Math.min(lo, h); hi = Math.max(hi, h);
    if (climbY(qx, qz) > 0.2 || indoorAt({ x: qx, z: qz })) return 'Здесь не копать';
    if (solidAt(qx, qz, 0.15)) return 'Мешает стена или мешки';
    for (const pp of parapets) if (Math.abs(pp.c.x - qx) < 6 && Math.abs(pp.c.z - qz) < 6) { const lx = (qx - pp.c.x) * pp.u.x + (qz - pp.c.z) * pp.u.z, lz = (qx - pp.c.x) * pp.n.x + (qz - pp.c.z) * pp.n.z; if (Math.abs(lx) < pp.L + 0.3 && Math.abs(lz) < 1.3) return 'Мешает бруствер траншеи'; }
  }
  if (hi - lo > 1.3) return 'Слишком крутой склон';
  if (lo < 0.3 || (SS.riverZ && Math.abs(z - SS.riverZ(x)) < 12)) return 'Слишком близко к воде — окоп зальёт';
  if (B.match && !inArena({ x, z }, 2)) return 'Здесь нельзя строить';
  for (const w of [-hw, 0, hw]) { const A = pt(-hl - 0.2, w), C = pt(hl + 0.2, w); _vs0.set(A[0], terrainG(A[0], A[1]) + 0.4, A[1]); _vs1.set(C[0], terrainG(C[0], C[1]) + 0.4, C[1]); if (SS.obstHit(_vs0, _vs1) != null) return 'Мешают корни дерева'; }
  for (const v of VEH) if (Math.hypot(v.pos.x - x, v.pos.z - z) < v.K.len / 2 + hl) return 'Мешает техника';
  for (const u of units) if (u !== me && u.down && !u.dead && !u.evac && Math.hypot(u.pos.x - x, u.pos.z - z) < hl + 0.8) return 'Мешает раненый';
  return '';
}
// вырыть участок окопа и завести в нём места для бойцов; o: {len, wid, D, wood}
function pitCell(x, z, a, o) {
  o = Object.assign({ len: 2.2, wid: 1.25, D: 1.1 }, o);
  const [p] = SS.pitAdd([Object.assign({ x, z, a }, o)]), u = new V3(p.ux, 0, p.uz), n = new V3(p.nx, 0, p.nz), pts = [], k = Math.max(1, Math.round(o.len / 2));
  for (let i = 0; i < k; i++) { const l = k > 1 ? -p.hl + 0.7 + (p.hl * 2 - 1.4) * i / (k - 1) : 0, w = -p.hw + 0.5, qx = x + p.ux * l + p.nx * w, qz = z + p.uz * l + p.nz * w; pts.push({ pos: new V3(qx, terrainH(qx, qz), qz), yaw: a, used: null, pit: p }); }
  const cv = { c: new V3(x, terrainG(x, z), z), u, n, mn: [-p.hl, -1.6, -0.3], mx: [p.hl, -1.5, 0.3], h: 0.3, pts: { h: pts, r: pts }, ns: true, struct: true, pit: p };
  covers.push(cv); BUILT.covers.push(cv); SG.dirty = true; if (B.mspots) B.mspots.push(...pts);
  return cv;
}
HOOK.dig = function () {
  if (!canDig(true)) return;
  PL.holes = PL.holes == null ? 4 : PL.holes;
  if (PL.holes <= 0) { feed('Сил копать больше нет — используйте мешки или готовые окопы', 'bad'); return; }
  if (P.jy > 0.05) return;
  const x0 = P.x, z0 = P.z, yaw = P.yaw, in0 = SS.pitAt(x0, z0), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const plan = () => {
    if (!in0) { const o = { x: x0 + fx * 0.1, z: z0 + fz * 0.1, a: yaw, len: 2.2, wid: 1.25 }; return Object.assign(o, { bad: pitBad(o.x, o.z, o.a, 1.1, 0.625, PL) }); }
    // удлинение: от стенки, в которую смотрит боец; ход идёт вдоль взгляда, бруствер остаётся со стороны противника
    let d = 0; while (d < 9 && SS.pitAt(x0 + fx * d, z0 + fz * d)) d += 0.1;
    if (d >= 9) return { bad: 'Окоп и так длинный — встаньте у края' };
    if (d > 1.6) return { bad: 'Подойдите к стенке, куда копать дальше' };
    let a = yaw + Math.PI / 2; if (Math.sin(a) * in0.nx + Math.cos(a) * in0.nz < 0) a -= Math.PI;
    const len = 2.8, c = d - 0.35 + len / 2, o = { x: x0 + fx * c, z: z0 + fz * c, a, len, wid: 1.15 };
    return Object.assign(o, { bad: pitBad(o.x + fx * 0.3, o.z + fz * 0.3, a, len / 2 - 0.3, 0.575, PL) });
  };
  const p0 = plan(); if (p0.bad) { feed(p0.bad, 'bad'); return; }
  const ok = SS.startAction('dig', in0 ? 7 : 9, () => {
    if (!canDig(false)) return;
    if (Math.hypot(P.x - x0, P.z - z0) > 1.2) { feed('Работа прервана: вы отошли', 'bad'); return; }
    const o = plan(); if (o.bad) { feed(o.bad, 'bad'); return; }
    const h0 = terrainH(P.x, P.z); pitCell(o.x, o.z, o.a, o); P.jy += Math.max(0, h0 - terrainH(P.x, P.z)); PL.holes--;
    for (let i = 0; i < 5; i++) SS.spawnPuff(_v.set(o.x + gauss() * 0.7, terrainG(o.x, o.z) + 0.3, o.z + gauss() * 0.7), 0x6b5236, 0.5, 1.1, 2, 0.4, 0.3);
    feed(in0 ? 'Ход прорыт (сил ещё на ' + PL.holes + ')' : 'Окоп готов. Стоя — стреляете поверх бруствера, сидя — вас не видно. «ОКОП» ещё раз — удлинить (сил на ' + PL.holes + ')', 'me');
    if (B.match) xpGain(5, 'Укрытие');
  }, 0.97);
  if (ok) feed(in0 ? 'Копаю ход дальше… 7 с' : 'Рою окоп… 9 с (не двигайтесь)', 'me');
};
// бойцы, под которыми вырыли окоп, опускаются на дно
function pitSettle(dt) {
  if (!PITS.length) return;
  for (const u of units) {
    if (u.veh || u.chute || u.state === 'move' || u.vcasIn) continue;
    const p = SS.pitAt(u.pos.x, u.pos.z); if (!p) continue;
    const dy = terrainH(u.pos.x, u.pos.z) - u.pos.y; if (dy < -0.01) u.pos.y += Math.max(dy, -dt * 4); else if (dy > 0) u.pos.y += Math.min(dy, dt * 3);
  }
}
// ФОБ: передовая база отделения — 3 стенки буквой П и радиостанция; работает как постоянная точка высадки
const fobGeo = merge([BX(0.5, 0.36, 0.34, 0, 0.18, 0, 0x3f4732), BX(0.44, 0.22, 0.3, 0, 0.47, 0, 0x2f3528), CY(0.012, 0.006, 2.6, 0.16, 1.6, 0.05, 0x1d1d1d), BX(0.2, 0.1, 0.05, -0.08, 0.62, 0.16, 0x9bdc5a)]);
HOOK.buildFob = function () {
  const M = B.match; if (!canDig(true) || !M || M.role !== 'lead') return;
  if (B.t < (M.fobT || 0)) { feed('ФОБ: ещё ' + Math.ceil(M.fobT - B.t) + ' с', 'bad'); return; }
  const bs = B.wm[B.side]; if (Math.hypot(P.x - bs[0], P.z - bs[1]) < 120) { feed('Слишком близко к базе — ФОБ ставят ближе к фронту', 'bad'); return; }
  if (foeNear(B.side, PL.pos, 45)) { feed('Противник рядом — ФОБ не развернуть', 'bad'); return; }
  const sp = digSpot(3.2, 1.6); if (sp.bad) { feed(sp.bad, 'bad'); return; }
  const x0 = P.x, z0 = P.z, yaw = P.yaw;
  const ok = SS.startAction('dig', 8, () => {
    if (!canDig(false) || !B.match) return;
    if (Math.hypot(P.x - x0, P.z - z0) > 1.5) { feed('Развёртывание ФОБ прервано: вы отошли', 'bad'); return; }
    if (foeNear(B.side, PL.pos, 30)) { feed('Противник рядом — развёртывание сорвано', 'bad'); return; }
    killFob(null);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const cx = P.x + fx * 1.4, cz = P.z + fz * 1.4, walls = [];
    const put = (ox, oz, ang, len) => { const x = cx + fx * oz + rx * ox, z = cz + fz * oz + rz * ox; if (!digSpotAt(x, z, ang, len / 2)) return; walls.push(bagWall(x, z, ang, len, 1.0, terrainHmin(x, z, ang, len / 2))); };
    put(0, 2.4, yaw, 3.6); put(-2.3, 0.6, yaw + Math.PI / 2, 2.6); put(2.3, 0.6, yaw + Math.PI / 2, 2.6);
    const mx = cx + fx * 1.2 + rx * 1.5, mz = cz + fz * 1.2 + rz * 1.5, m = new THREE.Mesh(fobGeo, lamV); m.position.set(mx, terrainH(mx, mz), mz); m.rotation.y = yaw; scene.add(m);
    M.fob = { pos: m.position.clone(), mesh: m, lost: 0 }; M.fobT = B.t + 90;
    feed('ФОБ развёрнут: вся команда может высаживаться здесь. Защищайте его!', 'me'); xpGain(40, 'ФОБ');
  }, 0.97);
  if (ok) feed('Разворачиваю ФОБ… (8 с, не двигайтесь)', 'me');
};
// боты окапываются: на позиции без контакта стрелок за 9 секунд роет себе ячейку, лицом к противнику
const DIG_MAX = 12;
function digDir(u) {
  let best = null, bd = 1e9; for (const q of TK[u.team].values()) { if (B.t - q.t > 90) continue; const d = q.pos.distanceTo(u.pos); if (d < bd && d > 40) { bd = d; best = q.pos; } }
  if (best) return best;
  const foe = enemyTeam(u.team);
  if (B.match && B.wm) return baseV(foe);
  if (WALL() && B.wm) return new V3(B.wm[foe][0], 0, B.wm[foe][1]);
  if (B.scen === 'def' || B.scen === 'att') return u.team === defTeam() ? new V3(u.pos.x, 0, u.pos.z - 600) : HILLV;
  return null;
}
function aiDigTick() {
  if ((B.digTk = (B.digTk || 0) + 1) % 3) return;   // ~ раз в 3 такта мозга
  B.digN = B.digN || { h: 0, r: 0 };
  for (const u of units) {
    if (u.digAt) {   // идёт работа
      if (!u.alive || u.down || u.state === 'move' || u.target || B.t - (u.hitT || -99) < 3) { u.digAt = null; continue; }
      if (B.t >= u.digAt.t) { const d = u.digAt; u.digAt = null; if (!pitBad(d.x, d.z, d.ang, 0.95, 0.6, u)) { pitCell(d.x, d.z, d.ang, { len: 1.9, wid: 1.2, D: 1.0 }); u.crouchT = 1; B.digN[u.team]++; u.dug = (u.dug || 0) + 1; if (isFriend(u.team) && u.squad === PL.squad) feed(clsName(u.cls) + ': окоп готов', 'me'); } }
      continue;
    }
    if (B.digN[u.team] >= DIG_MAX || u.dug || !u.alive || u.down || isBot(u) || u.veh || u.nest || u.mortar || u.mortarU || u.carry || u.chute || u.state === 'move' || u.state === 'camp' || u.target) continue;
    if (!['rifle', 'mg', 'lead', 'rpg'].includes(u.cls) || B.t < 25 || B.t - (u.hitT || -99) < 30 || inTrench(u.pos) || threatNear(u, 160) || Math.random() > 0.08) continue;
    if (covers.some((cv) => Math.abs(cv.c.x - u.pos.x) < 4 && Math.abs(cv.c.z - u.pos.z) < 4)) continue;   // укрытие уже есть рядом
    const tg = digDir(u); if (!tg) continue;
    const dx = tg.x - u.pos.x, dz = tg.z - u.pos.z, l = Math.hypot(dx, dz) || 1, ang = faceYaw(dx, dz);
    const x = u.pos.x, z = u.pos.z;
    if (PITS.length > 26 || pitBad(x, z, ang, 0.95, 0.6, u)) continue;
    u.digAt = { x, z, ang, t: B.t + 9 }; u.crouchT = 1;
  }
}
function terrainHmin(x, z, ang, hl) { const ux = Math.cos(ang), uz = -Math.sin(ang); return Math.min(terrainH(x, z), terrainH(x + ux * hl, z + uz * hl), terrainH(x - ux * hl, z - uz * hl)); }
function digSpotAt(x, z, ang, hl) { const ux = Math.cos(ang), uz = -Math.sin(ang), hs = [-hl, 0, hl].map((o) => terrainH(x + ux * o, z + uz * o)); if (Math.max(...hs) - Math.min(...hs) > 0.8) return false; for (const u of units) if (u.alive && Math.hypot(u.pos.x - x, u.pos.z - z) < 1.2) return false; return !(B.match && !inArena({ x, z }, 1)); }
function killFob(msg) { const M = B.match; if (!M || !M.fob) return; scene.remove(M.fob.mesh); M.fob = null; if (msg) feed(msg, 'bad'); }
function fobTick(dt) {
  const M = B.match; if (!M || !M.fob) return;
  const f = M.fob, foe = foeNear(B.side, f.pos, 15), own = foeNear(B.side === 'h' ? 'r' : 'h', f.pos, 15);
  f.lost = foe && !own ? f.lost + dt : Math.max(0, f.lost - dt * 2);
  if (f.lost > 12) killFob('ФОБ уничтожен противником');
}
function clearBuilt() {
  for (const cv of BUILT.covers) { const i = covers.indexOf(cv); if (i >= 0) covers.splice(i, 1); } SG.dirty = true;
  for (const so of BUILT.solids) { const i = SOLID.indexOf(so); if (i >= 0) SOLID.splice(i, 1); }
  if (BUILT.n0 >= 0) { nBags = BUILT.n0; bagMesh.count = nBags; bagMesh.instanceMatrix.needsUpdate = true; }
  SS.pitClear();
  BUILT.n0 = -1; BUILT.covers.length = 0; BUILT.solids.length = 0;
}
// --- захват точек ---
function advPoints(dt) {
  const M = B.match, F = M.F, me = B.side;
  for (const p of B.pts) {
    let nh = 0, nr = 0;
    for (const u of units) if (u.alive && !u.chute && !flying(u.veh) && Math.abs(u.pos.x - p.pos.x) < ADV_AR && Math.abs(u.pos.z - p.pos.z) < ADV_AR && Math.hypot(u.pos.x - p.pos.x, u.pos.z - p.pos.z) < ADV_AR) { if (u.team === 'h') nh++; else nr++; }
    const plIn = PL.alive && !PL.downed && !plFly() && Math.hypot(PL.pos.x - p.pos.x, PL.pos.z - p.pos.z) < ADV_AR; if (plIn) { if (PL.team === 'h') nh++; else nr++; }
    p.nh = nh; p.nr = nr; p.plIn = plIn;
    const okH = p.i === F.att.h || p.own === 'h', okR = p.i === F.att.r || p.own === 'r', d = nh - nr, old = p.own, c0 = p.cap;
    if (d > 0 && okH) p.cap = Math.min(100, p.cap + dt * ADV_RATE * Math.min(4, d));
    else if (d < 0 && okR) p.cap = Math.max(-100, p.cap - dt * ADV_RATE * Math.min(4, -d));
    p.trend = p.cap > c0 ? 1 : p.cap < c0 ? -1 : 0;
    p.own = p.cap >= 100 ? 'h' : p.cap <= -100 ? 'r' : old === 'h' && p.cap > 0 ? 'h' : old === 'r' && p.cap < 0 ? 'r' : null;
    p.contested = nh > 0 && nr > 0;
    if (p.own !== old) {
      const lab = { name: p.n + ' «' + p.name + '»' };
      if (old) {
        M.tk[old] = Math.max(0, M.tk[old] - 10);
        addKF(null, Object.assign({ team: old }, lab), 'потеряна', false, false);
        mPop(old === me ? 'Точка ' + p.n + ' потеряна! −10 тикетов' : 'Точка ' + p.n + ' противника нейтрализована', old === me ? 'bad' : 'st');
        if (old !== me && plIn) { M.pRec.sc += 100; xpGain(100, 'Нейтрализация точки'); }
      }
      if (p.own) {
        addKF(null, Object.assign({ team: p.own }, lab), 'взята', false, false);
        mPop(p.own === me ? 'Точка ' + p.n + ' «' + p.name + '» наша!' : 'Противник взял точку ' + p.n, p.own === me ? 'st' : 'bad');
        if (p.own === me && plIn) { M.caps++; M.pRec.sc += 200; xpGain(200, 'Захват точки ' + p.n); }
      }
      advFronts();
    }
    const k = Math.abs(p.cap) / 100, col = p.cap > 0 ? (me === 'h' ? [0.35, 0.6, 1] : [1, 0.32, 0.25]) : p.cap < 0 ? (me === 'r' ? [0.35, 0.6, 1] : [1, 0.32, 0.25]) : [0.75, 0.75, 0.75];
    p.flagM.color.setRGB(lerp(0.75, col[0], k), lerp(0.75, col[1], k), lerp(0.75, col[2], k));
  }
}
// --- построение ---
function buildAdv(cfg) {
  const S0 = ADV_SEC[cfg.map] || ADV_SEC.south, n = clamp(cfg.n | 0, 6, 30), me = B.side, foe = enemyTeam(me);
  cfg.diff = clamp(cfg.diff | 0, 0, 3);
  const A = { name: S0.name, rect: S0.rect, sp: { h: [S0.base.h], r: [S0.base.r] }, pts: S0.pts.map((q) => [q[0], q[2], q[3]]) };
  const T0 = 40 + n * 5;
  const M = B.match = { cfg, A, mode: 'adv', n, goal: 0, time: 1800, tLeft: 1800, tk: { h: T0, r: T0 }, tk0: T0, rounds: { h: 0, r: 0 }, round: 1, roundT: 0, phase: 'count', phT: B.t + 5,
    roster: [], streak: 0, bestStreak: 0, multiN: 0, multiT: -9, uavT: -99, strikes: 0, xp: 0, xpLog: {}, pDeadT: null, scoreT: 0, cleanT: 0, caps: 0,
    role: ADV_ROLES[cfg.role] ? cfg.role : 'rifle', spSel: 'auto', rally: null, rallyT: -99, strikeT: 1e9, bleedT: 0, F: null, pollT: 0, revs: 0 };
  M.score = M.tk;
  B.wm = { h: S0.base.h, r: S0.base.r };
  B.skill = { [me]: DIFFS[Math.max(1, cfg.diff - 1)], [foe]: DIFFS[cfg.diff] };
  mkMatchPoints(A.pts);
  B.pts.forEach((p, i) => { p.name = S0.pts[i][1]; p.i = i; p.cap = i < 2 ? 100 : i > 2 ? -100 : 0; p.own = i < 2 ? 'h' : i > 2 ? 'r' : null; p.nh = 0; p.nr = 0; p.trend = 0; });
  advFronts();
  advBaseMarks(S0);
  vehSetupAdv();
  B.pts.forEach((p) => addCrate(p.pos.x + 6, p.pos.z + 5, 0.4, true));
  const names = BOTNAMES.slice(); for (let i = names.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = names[i]; names[i] = names[j]; names[j] = t; }
  const gN = Math.max(2, Math.ceil(n / 8));
  for (const team of ['h', 'r']) {
    const mine = team === me;
    for (let k = 0; k < gN; k++) {
      const g = { id: 'a' + team + k, mteam: team, team, name: (mine ? SQN[k] : 'Противник: ' + (RSQN[k] || 'группа ' + (k + 1))), members: [], phase: 'deploy', route: [[0, 0]], wi: 0, turn: 0, smoked: false, order: 'hold', advRole: k % 2 === 0 || k === 1 ? 'att' : 'def', tactic: ['front', 'flankL', 'flankR'][k % 3] };
      if (k === 1) { g.motor = true; g.ms = 'load'; g.loadT = B.t; g.name = mine ? 'Мотострелки' : 'Противник: мотострелки'; }   // отделение на БТР-80
      squads.push(g);
      const size = Math.floor(n / gN) + (k < n % gN ? 1 : 0);
      const withPl = mine && k === 0, j0 = withPl && M.role === 'lead' ? 1 : 0;
      for (let j = j0; j < size + j0 - (withPl ? 1 : 0); j++) {
        const rec = { name: names.pop() || 'Боец ' + j, team, cls: ADV_COMP[j % ADV_COMP.length], k: 0, d: 0, a: 0, hs: 0, sc: 0, sq: g };
        M.roster.push(rec); advSpawnRec(rec, true);
      }
      if (withPl) { PL.squad = g; g.name = 'Моё отделение'; M.mySq = g; }
    }
  }
  M.pRec = { name: 'Вы', team: me, cls: M.role, k: 0, d: 0, a: 0, hs: 0, sc: 0, isPlayer: true, sq: PL.squad }; M.roster.push(M.pRec);
  mkBounds(A.rect);
  B.mspots = null; B.alarm = true;
  const fp = advSpawnOpts(me, false).filter((o) => o.i != null).sort((a, b) => (me === 'h' ? b.i - a.i : a.i - b.i))[0];
  return fp ? spawnAround(fp.pos, me, 12, 26) : baseV(me);
}
function advLoadout(role) {
  const M = B.match, R = ADV_ROLES[role] || ADV_ROLES.rifle; M.role = ADV_ROLES[role] ? role : 'rifle'; M.pRec.cls = M.role;
  const ids = R.w[B.side].map(SS.arMain);
  const cw = M.cfg.weapon && WIDX(M.cfg.weapon) >= 0 ? RIFLES[WIDX(M.cfg.weapon)] : null;
  if (cw && !cw.mounted && cw.org !== 'BOT') {
    if (M.role === 'rifle' && cw.type === 'auto' && cw.id !== 'pkm') ids[0] = cw.id;
    if (M.role === 'sniper' && cw.type === 'sniper') ids[0] = cw.id;
  }
  B.loadout = []; ids.forEach((id) => { const i = WIDX(id); if (i >= 0 && B.loadout.indexOf(i) < 0) B.loadout.push(i); });
  if (!B.loadout.length) B.loadout.push(WIDX('ak'));
  RIFLES.forEach((r) => { const t = TUR[r.id]; t.mags = magDefault(r); t.ammo = r.mag; t.reserve = r.type === 'rocket' ? (r.atgm ? 3 : r.gl ? 8 : r.smoke ? 1 : (R.rockets || 0)) : null; });
  SS.selectRifle(B.loadout[0]); SS.setAim('hip'); SS.updateWeaponUI();
  PL.kit = R.kits; PL.gren = R.gren; updateGrenBtn(); updateMedBtn();
  $('bGren').hidden = !(PL.gren > 0); $('bMed').hidden = false; $('bRepair').hidden = M.role !== 'driver'; $('bSquad').hidden = M.role !== 'lead'; $('bRally').hidden = M.role !== 'lead'; $('bFob').hidden = M.role !== 'lead'; PL.bags = bagsMax(); $('bDrone').hidden = !!B.match; $('bFpv').hidden = !!B.match; $('bAmmo').hidden = !!B.match;
  B.captain = false; document.body.classList.remove('captain');
  if (PL.squad) { PL.squad.player = M.role === 'lead'; PL.squad.order = M.role === 'lead' ? 'follow' : 'hold'; PL.squad.members.forEach((m) => { m.orderT = 0; }); }
  if (M.role === 'lead') { if (M.strikeT > B.t + 150) M.strikeT = B.t + 150; } else M.strikeT = 1e9;
}
function advStart() {
  const M = B.match;
  advLoadout(M.role);
  const tg = advAttPos(B.side); P.yaw = faceYaw(tg.x - P.x, tg.z - P.z); P.pitch = 0; PL.protT = B.t + 6;
  document.body.classList.add('match', 'adv');
  ['bArt', 'pts', 'bSurr'].forEach((id) => { const e = $(id); if (e) e.hidden = true; });
  MUI.kf.innerHTML = ''; MUI.pop.innerHTML = ''; MUI.dead.hidden = true; MUI.board.hidden = true; MUI.count.hidden = false; MUI.dep.hidden = true; MUI.give.hidden = true;
  $('feed').innerHTML = '';
  const me = B.side, F = M.F, at = B.pts[F.att[me]], R = ADV_ROLES[M.role];
  feed('Наступление · ' + M.A.name + ' · ' + M.n + '×' + M.n + ' · противник: ' + DIFFS[M.cfg.diff].n + '. Вы — ' + R.n.toLowerCase() + ', ' + (PL.squad ? PL.squad.name.toLowerCase() : 'отделение') + '. Задача: взять точку ' + at.n + ' «' + at.name + '». Брать можно только следующую по цепочке точку. Тикеты: ' + M.tk[me] + '.', 'me');
}
// --- гибель игрока и высадка ---
function advIncap(v) {
  const M = B.match; if (!M) return;
  if (v.isPlayer) { if (PL.incapC) return; PL.incapC = true; } else if (v.incapC) return; else v.incapC = true;
  const c = creditKill(v); if (!c) return;
  if (v.isPlayer) { M.killer = c.kr && c.kr !== c.vr ? c.kr.name : null; M.kWeap = c.weap; M.kDist = c.ka && c.ka !== PL && c.ka.pos ? Math.round(c.ka.pos.distanceTo(PL.pos)) : 0; M.streak = 0; }
}
function advPlayerDead() {
  const M = B.match;
  if (!PL.incapC) advIncap(PL);
  PL.incapC = false;
  M.tk[B.side] = Math.max(0, M.tk[B.side] - 1);
  M.pDeadT = B.t; M.pRec.deadT = B.t; M.depOpen = false;
  if (PL.squad && PL.squad.player) { PL.squad.player = false; PL.squad.order = 'hold'; }
  MUI.give.hidden = true;
}
function advRespawn() {
  const M = B.match; if (!M || PL.alive || B.over || M.pDeadT == null || B.t - M.pDeadT < ADV_RESP || M.tk[B.side] <= 0) return;
  const opts = advSpawnOpts(B.side, true).filter((o) => o.ok);
  const fwd = opts.filter((o) => o.i != null).sort((a, b) => (B.side === 'h' ? b.i - a.i : a.i - b.i))[0];
  const o = opts.find((q) => q.id === M.spSel) || fwd || opts[0];
  const p = spawnAround(o.pos, B.side, o.i != null ? 10 : o.id === 'rally' ? 1.8 : o.id === 'fob' ? 1.5 : 0, o.i != null ? 28 : o.id === 'rally' ? 4.5 : o.id === 'fob' ? 5 : 14);
  P.x = p.x; P.z = p.z; P.stance = 0; P.eye = 1.62; P.jy = 0; P.vy = 0; P.vault = null; P.lean = 0;
  PL.alive = true; PL.hp = 100; woundsReset(); PL.downed = false; PL.revives = 0; PL.protT = B.t + 3; PL.lastHit = -99; PL.incapC = false; PL.healer = null; PL.calledMedic = false;
  HOOK.dead = false; HOOK.speedMul = 1; HOOK.camRoll = 0; HOOK.camDY = 0; B.spect = false; B.deadT = 0; B.diedShown = false; B.dmgA = 0;
  advLoadout(M.role);
  const tg = advAttPos(B.side); P.yaw = faceYaw(tg.x - p.x, tg.z - p.z); P.pitch = 0;
  M.pDeadT = null; M.pRec.deadT = null; MUI.dep.hidden = true; MUI.board.hidden = true;
  feed('Высадка: ' + o.name + '. Роль: ' + ADV_ROLES[M.role].n.toLowerCase(), 'me');
  if (M.role === 'driver') {
    const bs = baseV(PL.team), free = VEH.filter((v) => v.alive && !v.K.air && v.team === PL.team && !(B.veh && B.veh.v === v) && Math.hypot(v.pos.x - bs.x, v.pos.z - bs.z) < 120 && !(v.crew.drive && v.crew.drive.squad && v.crew.drive.squad.player)).sort((a, b) => ({ bmp: 0, btr: 1, tigr: 2 }[a.kind] - { bmp: 0, btr: 1, tigr: 2 }[b.kind]));
    B.autoEnter = free[0] || null; if (!B.autoEnter) feed('Свободной машины на базе нет — ждите возрождения техники', 'bad');
  }
}
// карта участка: для экрана высадки и большой мини-карты
function drawSector(c, W, H, sel) {
  const M = B.match, r = M.A.rect, sx = r[2] - r[0], sz = r[3] - r[1], k = Math.min(W / sx, H / sz) * 0.96, ox = W / 2 - (r[0] + sx / 2) * k, oz = H / 2 - (r[1] + sz / 2) * k;
  const X = (x) => ox + x * k, Y = (z) => oz + z * k, me = B.side;
  c.clearRect(0, 0, W, H); c.fillStyle = '#141b10'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#1d2716'; c.fillRect(X(r[0]), Y(r[1]), sx * k, sz * k);
  c.strokeStyle = 'rgba(220,230,200,.07)'; c.lineWidth = 1;
  for (let x = Math.ceil(r[0] / 100) * 100; x < r[2]; x += 100) { c.beginPath(); c.moveTo(X(x), Y(r[1])); c.lineTo(X(x), Y(r[3])); c.stroke(); }
  for (let z = Math.ceil(r[1] / 100) * 100; z < r[3]; z += 100) { c.beginPath(); c.moveTo(X(r[0]), Y(z)); c.lineTo(X(r[2]), Y(z)); c.stroke(); }
  c.fillStyle = 'rgba(46,80,34,.75)'; for (const f of FOREST) { if (f.x < r[0] - f.r || f.x > r[2] + f.r || f.z < r[1] - f.r || f.z > r[3] + f.r) continue; c.beginPath(); c.arc(X(f.x), Y(f.z), Math.max(1.2, f.r * k), 0, TAU); c.fill(); }
  c.strokeStyle = 'rgba(90,140,170,.85)'; c.lineWidth = Math.max(2, 22 * k); c.beginPath();
  for (let x = r[0]; x <= r[2]; x += 20) { const z = SS.riverZ(x); if (x === r[0]) c.moveTo(X(x), Y(z)); else c.lineTo(X(x), Y(z)); } c.stroke();
  c.fillStyle = 'rgba(230,220,190,.3)'; for (const cv of covers) if (cv.struct && cv.c.x > r[0] && cv.c.x < r[2] && cv.c.z > r[1] && cv.c.z < r[3]) { c.save(); c.translate(X(cv.c.x), Y(cv.c.z)); c.rotate(Math.atan2(cv.u.z, cv.u.x)); c.fillRect(-cv.mx[0] * k, -Math.max(0.8, cv.mx[2]) * k, Math.max(1.5, cv.mx[0] * 2 * k), Math.max(1.5, Math.max(0.8, cv.mx[2]) * 2 * k)); c.restore(); }
  for (const q of PITS) if (q.x > r[0] && q.x < r[2] && q.z > r[1] && q.z < r[3]) { c.save(); c.translate(X(q.x), Y(q.z)); c.rotate(-q.a); c.fillStyle = '#8a6a42'; const w = Math.max(5, q.hl * 2 * (X(1) - X(0))); c.fillRect(-w / 2, -1.5, w, 3); c.restore(); }
  c.fillStyle = 'rgba(150,120,80,.8)'; for (const pp of parapets) if (pp.c.x > r[0] && pp.c.x < r[2] && pp.c.z > r[1] && pp.c.z < r[3]) c.fillRect(X(pp.c.x) - 1, Y(pp.c.z) - 1, 2, 2);
  // линия цепочки
  c.strokeStyle = 'rgba(240,230,200,.25)'; c.lineWidth = 1.5; c.setLineDash([4, 4]); c.beginPath(); B.pts.forEach((p, i) => { if (i) c.lineTo(X(p.pos.x), Y(p.pos.z)); else c.moveTo(X(p.pos.x), Y(p.pos.z)); }); c.stroke(); c.setLineDash([]);
  const col = (t) => (t ? (t === me ? '#5aa2ff' : '#ff5a46') : '#bdbdbd');
  for (const t of ['h', 'r']) { const b = B.wm[t], x = X(b[0]), y = Y(b[1]); c.fillStyle = col(t); c.fillRect(x - 7, y - 7, 14, 14); c.fillStyle = '#111'; c.font = '700 10px sans-serif'; c.textAlign = 'center'; c.fillText('Б', x, y + 4); }
  for (const p of B.pts) {
    const x = X(p.pos.x), y = Y(p.pos.z), R0 = Math.max(9, ADV_AR * k);
    c.fillStyle = col(p.own); c.globalAlpha = 0.22; c.beginPath(); c.arc(x, y, R0, 0, TAU); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = col(p.own); c.lineWidth = 2; c.beginPath(); c.arc(x, y, R0, 0, TAU); c.stroke();
    if (p.contested) { c.strokeStyle = '#ffd34d'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R0 + 4, 0, TAU); c.stroke(); }
    c.fillStyle = '#f4f0e0'; c.font = '700 13px sans-serif'; c.textAlign = 'center'; c.fillText(p.n, x, y + 5);
    c.font = '10px sans-serif'; c.fillStyle = 'rgba(240,235,215,.8)'; c.fillText(p.name, x, y + R0 + 12);
  }
  vehMM(c, X, Y);
  if (M.fob) { const x = X(M.fob.pos.x), y = Y(M.fob.pos.z); c.fillStyle = '#9bdc5a'; c.fillRect(x - 6, y - 6, 12, 12); c.fillStyle = '#10200a'; c.fillRect(x - 3, y - 3, 6, 6); }
  if (M.rally) { const x = X(M.rally.pos.x), y = Y(M.rally.pos.z); c.fillStyle = '#7ff0ff'; c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x + 7, y + 6); c.lineTo(x - 7, y + 6); c.closePath(); c.fill(); }
  for (const u of units) { if (u.team !== me) continue; const x = X(u.pos.x), y = Y(u.pos.z); if (!u.alive) { if (u.down && !u.dead && !u.evac) { c.fillStyle = 'rgba(255,90,70,.9)'; c.fillRect(x - 1.5, y - 1.5, 3, 3); } continue; } c.fillStyle = PL.squad && u.squad === PL.squad ? '#7ff0ff' : '#6fa8ff'; c.beginPath(); c.arc(x, y, 2.2, 0, TAU); c.fill(); }
  for (const [e, q] of TK[me]) { if (!e.alive || e.isPlayer || B.t - q.t > 20) continue; c.fillStyle = 'rgba(255,70,50,.85)'; c.fillRect(X(q.pos.x) - 2, Y(q.pos.z) - 2, 4, 4); }
  if (sel) for (const o of sel) { const x = X(o.pos.x), y = Y(o.pos.z); c.strokeStyle = o.on ? '#ffffff' : o.ok ? 'rgba(242,169,59,.9)' : 'rgba(150,150,150,.6)'; c.lineWidth = o.on ? 3 : 1.5; c.beginPath(); c.arc(x, y, o.on ? 15 : 12, 0, TAU); c.stroke(); }
  { const x = X(PL.pos.x), y = Y(PL.pos.z); if (PL.alive) { c.save(); c.translate(x, y); c.rotate(-P.yaw); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2); c.lineTo(-5, 5); c.closePath(); c.fill(); c.restore(); } else { c.strokeStyle = '#ff5a46'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 5, y - 5); c.lineTo(x + 5, y + 5); c.moveTo(x + 5, y - 5); c.lineTo(x - 5, y + 5); c.stroke(); } }
  return { X, Y };
}
function depOpts() { const M = B.match, opts = advSpawnOpts(B.side, true); const fwd = opts.filter((o) => o.i != null && o.ok).sort((a, b) => (B.side === 'h' ? b.i - a.i : a.i - b.i))[0]; const cur = opts.find((o) => o.id === M.spSel && o.ok) || (M.rally && opts.find((o) => o.id === 'rally' && o.ok)) || fwd || opts[0]; opts.forEach((o) => { o.on = o === cur; }); return opts; }
function renderDeploy(full) {
  const M = B.match, D = MUI.dep, opts = depOpts(), left = Math.max(0, ADV_RESP - (B.t - M.pDeadT)), me = B.side;
  D.querySelector('#dpKill').textContent = M.killer ? 'Вас вывел из строя ' + M.killer + (M.kWeap ? ' · ' + M.kWeap : '') + (M.kDist ? ' · ' + M.kDist + ' м' : '') : 'Вы выбыли';
  D.querySelector('#dpTk').innerHTML = 'Тикеты: <b class="fr">' + Math.round(M.tk[me]) + '</b> : <b class="en">' + Math.round(M.tk[enemyTeam(me)]) + '</b>';
  const go = D.querySelector('#dpGo'); go.disabled = left > 0 || M.tk[me] <= 0; go.textContent = M.tk[me] <= 0 ? 'Тикеты кончились' : left > 0 ? 'В бой через ' + Math.ceil(left) : 'В бой';
  const cv = D.querySelector('#dpMap'), cx = cv.getContext('2d'); M.depMap = drawSector(cx, cv.width, cv.height, opts);
  if (!full) { D.querySelectorAll('#dpSp .chip').forEach((b) => { const o = opts.find((q) => q.id === b.dataset.id); b.classList.toggle('on', !!(o && o.on)); b.disabled = !(o && o.ok); }); return; }
  const sp = D.querySelector('#dpSp'); sp.innerHTML = '';
  for (const o of opts) { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (o.on ? ' on' : '') + (o.ok ? '' : ' lock'); b.dataset.id = o.id; b.textContent = o.name + (o.ok ? '' : ' — ' + o.why); b.disabled = !o.ok; b.addEventListener('click', () => { M.spSel = o.id; renderDeploy(false); }); sp.appendChild(b); }
  const rl = D.querySelector('#dpRole'); rl.innerHTML = '';
  for (const id in ADV_ROLES) { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (id === M.role ? ' on' : ''); b.textContent = ADV_ROLES[id].n; b.addEventListener('click', () => { M.role = id; renderDeploy(true); }); rl.appendChild(b); }
  D.querySelector('#dpRoleN').textContent = ADV_ROLES[M.role].txt;
}
(function () {
  const d = document.createElement('div'); d.id = 'mdep'; d.className = 'panel'; d.hidden = true;
  d.innerHTML = '<div class="dph"><div><b class="dpt">Высадка</b> <span id="dpKill"></span></div><div id="dpTk"></div></div><div class="dpb"><canvas id="dpMap" width="440" height="440"></canvas><div class="dps"><h3>Точка высадки</h3><div id="dpSp" class="chips"></div><h3>Роль</h3><div id="dpRole" class="chips"></div><p class="note" id="dpRoleN"></p><div class="rowbtns"><button class="go" id="dpGo" type="button">В бой</button><button class="sbtn" id="dpMenu" type="button">Меню</button></div></div></div>';
  document.body.appendChild(d); MUI.dep = d;
  d.querySelector('#dpGo').addEventListener('click', () => advRespawn());
  d.querySelector('#dpMenu').addEventListener('click', () => SS.openMenu());
  d.querySelector('#dpMap').addEventListener('pointerdown', (e) => {
    const M = B.match; if (!M || !M.depMap) return; e.preventDefault();
    const cv = e.currentTarget, rc = cv.getBoundingClientRect(), x = (e.clientX - rc.left) / rc.width * cv.width, y = (e.clientY - rc.top) / rc.height * cv.height;
    let best = null, bd = 34; for (const o of depOpts()) { if (!o.ok) continue; const dd = Math.hypot(M.depMap.X(o.pos.x) - x, M.depMap.Y(o.pos.z) - y); if (dd < bd) { bd = dd; best = o; } }
    if (best) { M.spSel = best.id; renderDeploy(false); }
  });
  const g = document.createElement('button'); g.id = 'mgive'; g.type = 'button'; g.className = 'sbtn'; g.hidden = true; g.textContent = 'Не ждать санитара — на высадку';
  g.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (PL.alive && PL.downed && ADVM()) { feed('Вы выбыли — к выбору высадки', 'bad'); PL.hp = 0; playerDie(); } });
  document.body.appendChild(g); MUI.give = g;
  const rb = $('bRally'); if (rb) rb.addEventListener('click', () => placeRally());
})();
// --- ход боя ---
function advTick(dt) {
  const M = B.match, me = B.side, foe = enemyTeam(me);
  M.tLeft -= dt;
  advPoints(dt);
  if ((M.pollT -= dt) <= 0) {
    M.pollT = 0.5;
    const wave = B.t % 15 < 0.55; // подкрепления выходят волнами, а не по одному
    for (const r of M.roster) {
      if (r.isPlayer) continue;
      const u = r.unit, out = !u || (!u.alive && !u.vcasIn && (u.dead || u.evac || !u.down));
      if (out && r.deadT == null) { r.deadT = B.t; M.tk[r.team] = Math.max(0, M.tk[r.team] - 1); }
      if (out && r.deadT != null && B.t - r.deadT > ADV_BOTRESP && wave && M.tk[r.team] > 0) advSpawnRec(r, false);
    }
    if (M.rally && foeNear(me, M.rally.pos, 12)) killRally('Точку сбора захватил противник');
    fobTick(dt);
  }
  if ((M.bleedT += dt) >= 15) {
    M.bleedT = 0;
    let oh = 0, or = 0; for (const p of B.pts) { if (p.own === 'h') oh++; else if (p.own === 'r') or++; }
    const bl = (d) => (d >= 4 ? 2 : d >= 2 ? 1 : 0); M.tk.r = Math.max(0, M.tk.r - bl(oh - or)); M.tk.h = Math.max(0, M.tk.h - bl(or - oh));
  }
  for (const u of units) if (u.alive && u.hp < 100 && B.t - (u.hitT || -99) > 10) u.hp = Math.min(100, u.hp + 3 * dt);
  if (PL.alive && !PL.downed && !(PL.bleed > 0) && PL.hp < 100 && B.t - PL.lastHit > 10) PL.hp = Math.min(100, PL.hp + 3 * dt);
  if (M.uavT > B.t && (M.uavAcc = (M.uavAcc || 0) + dt) > 0.5) { M.uavAcc = 0; for (const u of units) if (u.alive && u.team === foe) share(me, u, null); }
  if (M.role === 'lead' && PL.alive && B.t > M.strikeT) { M.strikeT = B.t + 150; if (M.strikes < 2) { M.strikes++; mPop('Миномёты готовы: удар по точке прицела — кнопка «УДАР»', 'st'); } }
  // конец боя
  const F = M.F;
  if (M.tk.h <= 0 || M.tk.r <= 0) { matchEnd(M.tk.h <= 0 && M.tk.r <= 0 ? 'draw' : M.tk.h <= 0 ? 'r' : 'h'); return; }
  if (F.att.h < 0) { matchEnd('h'); return; }
  if (F.att.r < 0) { matchEnd('r'); return; }
  if (M.tLeft <= 0) { matchEnd(M.tk.h > M.tk.r ? 'h' : M.tk.r > M.tk.h ? 'r' : 'draw'); return; }
  if ((M.cleanT += dt) > 1) {
    M.cleanT = 0;
    for (const u of units.slice()) if (!u.alive && u.rec && u.rec.unit !== u && B.t - (u.downT || 0) > 12) removeUnit(u);
    while (drops.length > 14) { const d0 = drops.shift(); scene.remove(d0.mesh); }
  }
}
function advHud() {
  const M = B.match, me = B.side, foe = enemyTeam(me), F = M.F;
  $('bH').textContent = Math.max(0, Math.round(M.tk[me])); $('bR').textContent = Math.max(0, Math.round(M.tk[foe]));
  const tt = Math.max(0, M.tLeft), vs = $('bbar').querySelector('.vs');
  if (vs) vs.textContent = Math.floor(tt / 60) + ':' + String(Math.floor(tt % 60)).padStart(2, '0');
  const ob = $('obj');
  if (ob) {
    let t = B.pts.map((p) => '<b class="' + (p.own ? (p.own === me ? 'fr' : 'en') : 'nn') + (p.contested ? ' c' : '') + (p.i === F.att[me] ? ' at' : '') + '">' + p.n + '</b>').join('');
    const inP = B.pts.find((p) => p.plIn), ai = F.att[me], di = F.def[me];
    if (inP) { const pct = Math.round(me === 'h' ? (inP.cap + 100) / 2 : (100 - inP.cap) / 2), up = me === 'h' ? inP.trend > 0 : inP.trend < 0, dn = me === 'h' ? inP.trend < 0 : inP.trend > 0; t += ' · ' + inP.n + ' «' + inP.name + '» ' + pct + '%' + (up ? ' ▲ захват' : dn ? ' ▼ теряем' : inP.contested ? ' — бой' : inP.i === ai || inP.own === me ? '' : ' — не по цепочке'); }
    else if (ai >= 0) { const p = B.pts[ai]; t += ' · атака: ' + p.n + ' «' + p.name + '» ' + (PL.alive ? Math.round(p.pos.distanceTo(PL.pos)) + ' м' : ''); }
    if (!inP && di >= 0 && (B.pts[di].contested || Math.abs(B.pts[di].cap) < 100)) t += ' · <b class="en">' + B.pts[di].n + ' атакуют!</b>';
    ob.innerHTML = t + ' · вы: ' + M.pRec.k + '/' + M.pRec.d;
  }
  $('bArt').hidden = !(M.strikes > 0 && PL.alive && !B.over); if (M.strikes > 0) { $('artTxt').textContent = 'УДАР ×' + M.strikes; $('bArt').disabled = false; }
  MUI.give.hidden = !(PL.alive && PL.downed && !B.over);
  if (!PL.alive && M.pDeadT != null && !B.over) {
    if (B.t - M.pDeadT > 2.2) { if (MUI.dep.hidden) { MUI.dep.hidden = false; renderDeploy(true); } else renderDeploy(false); }
    MUI.dead.hidden = !MUI.dep.hidden; if (!MUI.dead.hidden) MUI.dead.innerHTML = '<div class="dt">ВЫ ВЫБЫЛИ</div>' + (M.killer ? '<div class="dk">' + M.killer + (M.kWeap ? ' · ' + M.kWeap : '') + (M.kDist ? ' · ' + M.kDist + ' м' : '') + '</div>' : '');
  } else { MUI.dead.hidden = true; if (!MUI.dep.hidden && PL.alive) MUI.dep.hidden = true; }
  const r = M.A.rect, eb = B.wm[foe], nearE = PL.alive && Math.hypot(P.x - eb[0], P.z - eb[1]) < 80, near = PL.alive && (P.x - r[0] < 8 || r[2] - P.x < 8 || P.z - r[1] < 8 || r[3] - P.z < 8);
  MUI.edge.hidden = !(near || nearE); if (nearE) MUI.edge.textContent = 'БАЗА ПРОТИВНИКА — ПРОХОДА НЕТ'; else if (near) MUI.edge.textContent = 'ГРАНИЦА УЧАСТКА';
  if (!MUI.board.hidden) drawBoard();
  advSquadRow();
}
// строка «Моё отделение»: роль, состояние, таймер возвращения
const ADV_RL = { lead: 'К', medic: '+', rifle: 'А', mg: 'П', rpg: 'Г', sniper: 'С' };
function advSquadRow() {
  const M = B.match; let el = MUI.sqr;
  if (!el) { el = MUI.sqr = document.createElement('div'); el.id = 'sqRow'; document.body.appendChild(el); }
  if ((M.sqrT = (M.sqrT || 0) + 1) % 6) return;
  if (!M.mySq || B.over) { el.hidden = true; return; }
  el.hidden = false;
  let h = '<i class="me' + (!PL.alive ? ' out' : PL.downed ? ' dn' : PL.hp < 60 ? ' hw' : '') + '" title="Вы">' + (ADV_RL[M.role] || 'Я') + '</i>';
  for (const r of M.roster) {
    if (r.isPlayer || r.sq !== M.mySq) continue;
    const u = r.unit, st = !u || (!u.alive && !u.down) || u.dead || u.evac ? 'out' : !u.alive ? 'dn' : u.hp < 60 ? 'hw' : '';
    const tl = st === 'out' && r.deadT != null ? Math.max(0, Math.ceil(ADV_BOTRESP - (B.t - r.deadT))) : '';
    h += '<i class="' + st + '">' + (ADV_RL[r.cls] || '·') + (tl ? '<s>' + tl + '</s>' : '') + '</i>';
  }
  if (el.innerHTML !== h) el.innerHTML = h;
}
function reinforce(team, n, msg) {
  const man = team === 'h' || B.pvp, comp = man ? ['lead', 'rifle', 'mg', 'rifle', 'rpg', 'medic'] : ['assault', 'heavy', 'assault', 'rocket'];
  B.rfN = (B.rfN || 0) + 1;
  let base, phase = 'march', route = null, wi = 1;
  if (WALL()) { const own = B.wm[team], en = B.wm[enemyTeam(team)]; base = new V3(own[0], 0, own[1] + (team === 'h' ? 150 : -150)); route = [[en[0], en[1]]]; wi = 0; }
  else if (team === attTeam()) { if (team === 'r') { route = ROUTES[B.rfN % ROUTES.length]; base = new V3(route[0][0], 0, route[0][1]); } else { route = HROUTES[B.rfN % HROUTES.length]; base = new V3(route[0][0], 0, route[0][1] - 130); } }
  else { base = new V3(gauss() * 25, 0, 190); phase = 'hold'; }   // резерв обороны выходит из деревни, а не возникает на позициях
  const g = { id: 'rf' + B.rfN, team, name: 'Подкрепление ' + B.rfN, members: [], phase, route, wi, turn: 0, smoked: false, order: 'hold', tactic: ['front', 'flankL', 'flankR'][B.rfN % 3] };
  for (let i = 0; i < n; i++) {
    const x = base.x + (i - n / 2) * 5, z = base.z + (i % 2) * 4;
    const u = makeUnit(team, comp[i % comp.length], new V3(x, terrainH(x, z), z), team === 'h' ? 0 : Math.PI); u.squad = g; g.members.push(u);
    const lnR = B.fallback ? 3 : (B.line && B.line[team]) || 0;
    if (phase === 'hold' && lnR >= 1) { const sp = (lnR >= 3 ? POI.vil.spots : lnR === 2 ? campLineSpots().spots : slots.rear).filter((q) => !q.used).sort((a, b) => Math.hypot(a.pos.x, a.pos.z - 60) - Math.hypot(b.pos.x, b.pos.z - 60))[0]; if (sp) { sendTo(u, sp, i * 0.3); u.run = true; u.home = sp; } }
    else if (phase === 'hold') { const s = slots.front.filter((q) => !q.used).sort((a, b) => a.pos.distanceTo(u.pos) - b.pos.distanceTo(u.pos))[0] || slots.rear.find((q) => !q.used); if (s) { sendTo(u, s, i * 0.3); u.run = true; u.home = s; } }
  }
  squads.push(g);
  if (isFriend(team)) cmdSay('Подкрепление прибыло: ' + n + (man ? ' бойцов' : ' роботов') + (msg ? '. ' + msg : ''));
  else feed('К противнику подошло подкрепление: ' + n + (man ? ' бойцов' : ' роботов') + (msg ? '. ' + msg : ''), 'bad');
}
// бой замер (больше минуты без потерь у обеих сторон): наступающий собирает всех свободных и ведёт перебежками прямо на противника
function stallTick() {
  if (B.op || B.match || B.pts || !B.pvp || B.evac || B.t < 200) return;
  const nh = aliveN('h'), nr = aliveN('r'), key = nh * 1000 + nr;
  if (B.stK !== key) { B.stK = key; B.stT = B.t; B.stT0 = B.t; }
  const team = WALL() ? (nh >= nr ? 'h' : 'r') : attTeam();
  // от наступающих осталась горстка, и две минуты тишина — остатки уходят (если это не ваша сторона: за своих решаете вы)
  // пять минут без единой потери даже после общих атак — штурм выдохся
  if (B.t - (B.stT0 || B.t) > 300 && B.stN >= 2 && !(PL.alive && PL.team === team)) { endBattle(B.side !== team, WALL() ? 'Противник выдохся и отошёл' : 'Атака выдохлась — противник отошёл', true); return; }
  if (B.t - (B.stT0 || B.t) > 120 && !(PL.alive && PL.team === team) && aliveN(team) <= Math.max(3, Math.round(((B.n0 && B.n0[team]) || 20) * 0.16)) && aliveN(enemyTeam(team)) > aliveN(team)) { endBattle(B.side !== team, WALL() ? 'Противник разбит — остатки отошли' : 'Атака выдохлась — остатки противника отошли', true); return; }
  if (B.wd && B.wd[team]) return;
  if (!B.stPush && B.t - (B.stT || B.t) > 75) {
    B.stPush = { team, until: B.t + 90 }; B.stN = B.stNK === key ? (B.stN || 0) + 1 : 1; B.stNK = key;
    // второй бросок подряд без толку — некому идти: миномётчики бросают миномёты и берутся за автоматы (обе стороны: резервов больше нет)
    if (B.stN >= 2) for (const T of ['h', 'r']) { let n = 0; for (const u of units) if (u.team === T && u.alive && !u.down && u.mortar) { u.mortar.crew = u.mortar.crew.filter((c) => c !== u); u.mortar = null; u.orderT = 0; n++; } if (n) { if (isFriend(T)) cmdSay('Миномётчикам — бросить миномёты, взять автоматы! Все в цепь (' + n + ' чел.)'); else feed('Миномётчики противника взялись за автоматы', 'me'); } }
    if (isFriend(team)) cmdSay('Топчемся на месте! Всем группам, разведке и экипажам — общий бросок на противника!'); else feed('Противник собрал всех, кто остался, и идёт в общую атаку!', 'bad');
  }
  const S1 = B.stPush; if (!S1) return;
  if (B.stK !== S1.key && S1.key != null && B.t > S1.until) { B.stPush = null; B.stT = B.t; return; }   // пошли потери — бой снова живой
  S1.key = S1.key == null ? key : S1.key;
  if (B.t > S1.until) { S1.until = B.t + 90; if (B.stN < 2) { B.stPush = null; B.stT = B.t - 40; return; } }
  const foes = units.filter((u) => u.team !== S1.team && u.alive && !u.down && !u.surrendered && !u.recon).map((u) => u.pos); if (PL.alive && PL.team !== S1.team) foes.push(PL.pos);
  if (!foes.length) return;
  // броня — вперёд вместе с пехотой
  for (const v of VEH) if (v.alive && v.team === S1.team && v.campV && !(B.veh && B.veh.v === v)) { const f = foes.reduce((a, q) => (q.distanceTo(v.pos) < a.distanceTo(v.pos) ? q : a)); v.campV.catT = B.t + 12; v.campV.catP = f.clone(); }
  let k = 0;
  for (const u of units) {
    if (u.team !== S1.team || !u.alive || u.down || u.veh || u.mortar || u.mortarU || u.nest || u.chute || u.carry || u.patient || u.ags || u.surrendered || (u.squad && u.squad.player) || u.state === 'move') continue;
    k++; if ((k + Math.floor(B.t / 6)) % 2) continue;   // половина бежит, половина прикрывает
    const f = foes.reduce((a, q) => (q.distanceTo(u.pos) < a.distanceTo(u.pos) ? q : a)), d = f.distanceTo(u.pos); if (d < 30) continue;
    const step = Math.min(d - 18, d > 350 ? 110 : 42), p = u.pos.clone().lerp(f, step / d), sp = d < 350 ? nearCover({ pos: p, team: u.team, alive: true }, 16, f) : null;
    if (sp && sp.pos.distanceTo(f) < d - 12) sendTo(u, sp, Math.random() * 0.6, null, true); else sendTo(u, null, Math.random() * 0.6, p.add(_v.set(gauss() * 5, 0, gauss() * 3)), true);
    u.run = true; u.orderT = B.t + 8;
  }
}
function campaignTick() {
  for (const e of B.campEv) {
    if (e.done) continue;
    const ok = e.t != null ? B.t >= e.t : e.low != null ? aliveN(e.lowTeam) < e.low * (B.n0 ? B.n0[e.lowTeam] : 1) : false;
    if (!ok) continue;
    e.done = true;
    if (e.type === 'reinf') reinforce(e.team, e.n || clamp(Math.round((e.frac || 0.25) * (B.t < 240 ? 1.7 : 1) * ((B.n0 && B.n0[e.team]) || 16)), 3, 16), e.msg);
    else if (e.type === 'weather') { SS.setWeather(e.to); if (isNight() && SS.VIS.mode === 'off' && PL.robot) SS.setVision('thermal'); cmdSay(e.msg || 'Погода меняется'); }
    else if (e.type === 'msg') cmdSay(e.msg);
    else if (e.type === 'veh') campVeh(e);
  }
}
// обычный бой «люди против людей»: по ходу боя обе стороны вводят технику с мехводами и десантом
function autoVehEv() {
  if (B.scen === 'match' || !B.pvp || S.aiVeh === false || !['def', 'att', 'wall'].includes(B.scen)) return [];
  const A = attTeam(), D = defTeam(), E = (t, team, kind, pass) => ({ t, type: 'veh', team, kind, pass, done: false });
  const RF = (low, team, frac, msg) => ({ low, lowTeam: team, type: 'reinf', team, frac, msg, done: false });   // численность — доля от начальной
  if (B.scen === 'def') return [E(45, A, 'tigr', 3), E(100, A, 'btr', 5), E(150, D, 'bmp', 3), E(230, A, 'bmp', 4), E(340, A, 'btr', 5), RF(0.5, D, 0.25, 'Резерв из деревни')];
  if (B.scen === 'att') return [E(60, D, 'bmp', 3), E(80, A, 'btr', 5), E(160, A, 'tigr', 3), E(200, D, 'btr', 4),
    RF(0.6, D, 0.3, 'Резерв из деревни'), RF(0.35, D, 0.3, 'Второй резерв'), RF(0.6, A, 0.35, 'Второй эшелон'), RF(0.35, A, 0.25, 'Третий эшелон')];   // оборона сразу с бронёй в опорном пункте
  return [E(60, 'h', 'btr', 5), E(75, 'r', 'btr', 5), E(190, 'h', 'bmp', 4), E(205, 'r', 'bmp', 4),
    ...['h', 'r'].flatMap((q) => [RF(0.6, q, 0.3, 'Второй эшелон'), RF(0.35, q, 0.3, 'Последний резерв')])];
}
// кампания: бронетехника в обычном бою — выходит из-за своих порядков, высаживает десант и поддерживает огнём с дистанции
// медиана положения своих — по основной массе, без дальних дозоров
function teamMed(team) { const xs = [], zs = []; for (const u of units) if (u.alive && !u.down && u.team === team && !u.veh) { xs.push(u.pos.x); zs.push(u.pos.z); } if (!xs.length) return null; xs.sort((a, b) => a - b); zs.sort((a, b) => a - b); const m = xs.length >> 1; return new V3(xs[m], 0, zs[m]); }
function teamC(team) { const c = new V3(); let n = 0; for (const u of units) if (u.alive && !u.down && u.team === team && !u.veh) { c.add(u.pos); n++; } return n ? c.divideScalar(n) : null; }
function campVeh(e) {
  if (!BATTLE_MAP || !B.active) return;
  const team = e.team || 'r', kind = VK[e.kind] ? e.kind : 'btr', own = teamC(team), en = teamC(enemyTeam(team)) || PL.pos;
  if (!own) return;
  const dx = own.x - en.x, dz = own.z - en.z, d = Math.hypot(dx, dz) || 1;
  let v = null;
  for (const back of [150, 100, 60, 20]) { const p = new V3(own.x + dx / d * back, 0, own.z + dz / d * back); p.y = terrainH(p.x, p.z); if (p.y < -0.5) continue; v = vehNear(kind, team, p, faceYaw(-dx, -dz), 0); if (v) { v.campV = { home: p }; break; } }
  if (!v) return;
  vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun'); v.crewed = true;
  const n = Math.min(e.pass | 0, v.K.cap);
  if (n) {
    B.rfN = (B.rfN || 0) + 1;
    const g = { id: 'cv' + B.rfN, team, name: 'Десант ' + v.K.name, members: [], phase: 'hold', route: [[en.x, en.z]], wi: 0, turn: 0, smoked: false, order: 'hold', tactic: 'front', cveh: v };
    const comp = ['lead', 'rifle', 'rpg', 'mg', 'rifle', 'medic', 'rifle'];
    for (let i = 0; i < n; i++) { const u = makeUnit(team, comp[i % comp.length], v.pos.clone(), v.yaw); u.squad = g; g.members.push(u); vehBoard(v, u, 'pass'); }
    squads.push(g); v.campV.g = g;
  }
  const msg = e.msg || (v.K.name + (n ? ' с десантом' : ''));
  if (isFriend(team)) cmdSay('К нам вышла бронетехника: ' + msg); else feed('Противник ввёл технику: ' + msg, 'bad');
}
// ===================== ПЛЕННЫЕ, ПОДНОСЧИК БК, РЕМОНТ ИИ =====================
function nearPOW() { if (!B.active || !PL.alive) return null; for (const u of units) if (u.surrendered && !u.vip && u.alive && u.team !== PL.team && Math.hypot(u.pos.x - P.x, u.pos.z - P.z) < 3.2) return u; return null; }
function capturePOW(u) {
  u.alive = false; u.down = true; u.evac = true; u.stab = true; u.writhe = false; u.pow = true; u.surrendered = false; u.pose = 'sit'; if (u.rig && u.rig.gun) u.rig.gun.visible = false;
  { const cc = ccpFor(PL.team, PL.pos); if (cc) { const a = Math.random() * TAU, x = cc.pos.x + Math.cos(a) * 5, z = cc.pos.z + Math.sin(a) * 5; u.pos.set(x, terrainH(x, z), z); } }   // отконвоирован в тыл
  B.pows = (B.pows || 0) + 1; B.kills = (B.kills || 0) + 1;
  // допрос: пленный выдаёт позиции своих
  let n = 0; for (const e of units) if (e.alive && e.team === u.team && !e.surrendered && e.pos.distanceTo(u.pos) < 1200) { share(PL.team, e, null); n++; }
  feed('Пленный взят (' + B.pows + '). На допросе показал позиции: ' + n + ' чел. отмечены на карте', 'me');
}
function powTick() {
  // одиночки, отрезанные от своих, раненые и прижатые огнём, поднимают руки перед игроком
  if (!PL.alive || B.match) return;
  for (const u of units) {
    if (!u.alive || u.down || u.surrendered || u.team === PL.team || isBot(u) || u.veh || u.nest || u.mortar) continue;
    const d = Math.hypot(u.pos.x - PL.pos.x, u.pos.z - PL.pos.z); if (d > 45) continue;
    if (!(u.hp < 55 || u.supp > 2.5 || u.reloadT > 0)) continue;
    let mates = 0; for (const m of units) if (m !== u && m.alive && !m.down && m.team === u.team && m.pos.distanceTo(u.pos) < 70) mates++;
    if (mates > 0) continue;
    const ownN = units.filter((m) => m.alive && m.team === PL.team && m.pos.distanceTo(u.pos) < 60).length + 1;
    if (Math.random() < 0.06 * ownN * (u.hp < 40 ? 2 : 1)) { u.surrendered = true; u.target = null; u.state = 'hold'; u.dest = null; if (VO()) VO().shout('giveup', u, { cd: 4, gap: 0 }); feed(clsName(u.cls) + ' противника бросил оружие и поднял руки! Подойдите — «В ПЛЕН»', 'me'); }
  }
}
// подносчик: по запросу ближайший свободный боец бежит от ящика к игроку и ставит ящик БК
HOOK.ammoReq = function () {
  if (!B.active || !PL.alive || B.match) return;
  if (B.ammoVeh && B.ammoVeh.v.alive) { feed(B.ammoVeh.v.K.name + ' с БК в пути: ' + Math.round(B.ammoVeh.v.pos.distanceTo(PL.pos)) + ' м', 'me'); return; }
  if (B.ammoRun && B.ammoRun.u.alive) { feed('Подносчик уже бежит: ' + Math.round(B.ammoRun.u.pos.distanceTo(PL.pos)) + ' м', 'me'); return; }
  if (B.t < (B.ammoT || 0)) { feed('Боеприпасы будут через ' + Math.ceil(B.ammoT - B.t) + ' с', 'bad'); return; }
  let best = null, bd = 450;
  for (const u of units) { if (!u.alive || u.down || u.team !== PL.team || isBot(u) || u.veh || u.nest || u.mortar || u.ags || u.recon || u.carry || u.surrendered || u.cls === 'mg' || u.cls === 'lead') continue; const d = u.pos.distanceTo(PL.pos); if (d < 6 || d > bd) continue; bd = d; best = u; }
  // далеко от ящиков или пешком некому — БК везёт своя машина
  if (!best || bd > 120) {
    const veh = VEH.filter((v) => v.alive && !v.K.air && v.team === PL.team && v !== (B.veh && B.veh.v) && v.crew.drive && v.crew.drive.alive && v.sys.whl > 0.3 && v.sys.eng > 0.3 && v.pos.distanceTo(PL.pos) < 1600).sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0];
    if (veh && (!best || bd > 220 || veh.pos.distanceTo(PL.pos) < bd * 2.5)) { const p0 = PL.pos.clone(); veh.cmd = { pos: p0, t: B.t + 150 }; veh.ai.t = 0; veh.ai.arr = false; if (veh.mode === 'wait' || veh.mode === 'rtb') veh.mode = 'support';
      B.ammoVeh = { v: veh, t: B.t, reT: B.t + 5 }; B.ammoT = B.t + 90; feed(veh.K.name + ': везём БК, ' + Math.round(veh.pos.distanceTo(PL.pos)) + ' м — обозначьте себя!', 'me'); return; }
  }
  if (!best) { feed('Свободных подносчиков нет — идите к ящику сами', 'bad'); return; }
  B.ammoRun = { u: best, t: B.t, reT: 0 }; B.ammoT = B.t + 90;
  feed(clsName(best.cls) + ': несу БК, ' + Math.round(bd) + ' м — прикройте!', 'me');
};
function ammoTick() {
  const V = B.ammoVeh;
  if (V) { const v = V.v;
    if (!v.alive) { feed('Машину с БК подбили!', 'bad'); B.ammoVeh = null; B.ammoT = B.t + 30; }
    else if (B.t - V.t > 150) { feed(v.K.name + ': не пробились с БК', 'bad'); B.ammoVeh = null; v.cmd = null; }
    else if (v.pos.distanceTo(PL.pos) < 14 && Math.abs(v.sp) < 2) { const a = v.yaw + Math.PI / 2; addCrate(v.pos.x + Math.sin(a) * 3, v.pos.z + Math.cos(a) * 3, v.yaw, true); addCrate(v.pos.x + Math.sin(a) * 3 + 1, v.pos.z + Math.cos(a) * 3, v.yaw, true); feed(v.K.name + ' подвёз БК: 2 ящика у машины', 'me'); B.ammoVeh = null; v.cmd = null; }
    else if (B.t > V.reT && v.cmd) { V.reT = B.t + 5; v.cmd.pos.copy(PL.pos); }
  }
  const A = B.ammoRun; if (!A) return;
  const u = A.u;
  if (!u.alive || u.down) { feed('Подносчик ранен — БК не дошёл', 'bad'); B.ammoRun = null; B.ammoT = B.t + 30; return; }
  if (B.t - A.t > 90) { feed('Подносчик не смог пробиться', 'bad'); B.ammoRun = null; return; }
  const d = u.pos.distanceTo(PL.pos);
  if (d < 4) { const a = Math.atan2(u.pos.x - PL.pos.x, u.pos.z - PL.pos.z); addCrate(PL.pos.x + Math.sin(a) * 1.6, PL.pos.z + Math.cos(a) * 1.6, a, true); feed('БК доставлен — ящик рядом с вами («ВЗЯТЬ»)', 'me'); B.ammoRun = null; u.orderT = 0; return; }
  if (B.t > A.reT) { A.reT = B.t + 3; sendTo(u, null, 0, PL.pos.clone().add(new V3(1.5, 0, 1.5)), true); u.run = true; u.orderT = B.t + 6; }
}
function aiRepairTick() {
  for (const v of VEH) {
    if (!v.alive || flying(v) || Math.abs(v.sp) > 0.3) { v.repT = 0; continue; }
    const mine = v === (B.veh && B.veh.v);
    const bad = v.sys.eng < 0.8 || v.sys.whl < 0.8 || v.sys.tur < 0.8 || v.fire || v.hp < v.K.hp * 0.6;
    if (!bad) continue;
    const bs = B.wm && B.wm[v.team], atBase = bs && Math.hypot(v.pos.x - bs[0], v.pos.z - bs[1]) < 60 && !v.towBy;
    if (atBase) { v.bRep = (v.bRep || 0) + 1; if (v.bRep >= 15) { v.bRep = 0; for (const k in v.sys) v.sys[k] = 1; v.fire = 0; v.hp = Math.max(v.hp, v.K.hp * 0.75); if (isFriend(v.team)) feed('Ремонтники на базе восстановили ' + v.K.name, 'me'); } else if (mine && v.bRep === 1) feed('База: стойте на месте, ремонт 15 с', 'me'); continue; }
    v.bRep = 0; if (mine) { v.repT = 0; continue; }
    if (!(v.crew.drive && v.crew.drive.alive) || v.hp < v.K.hp * 0.6 && !(v.sys.eng < 0.8 || v.sys.whl < 0.8 || v.sys.tur < 0.8 || v.fire)) continue;
    let danger = false; for (const [e, q] of TK[v.team]) if (e.alive && B.t - q.t < 15 && q.pos.distanceTo(v.pos) < 250) { danger = true; break; }
    if (danger) { v.repT = 0; continue; }
    v.repT = (v.repT || 0) + 1;
    if (v.repT >= 12) { v.repT = 0; for (const k in v.sys) v.sys[k] = Math.min(1, v.sys[k] + 0.35); v.fire = 0; v.hp = Math.min(v.K.hp, v.hp + v.K.hp * 0.1); if (isFriend(v.team)) feed('Экипаж ' + v.K.name + ' устранил повреждения', 'me'); }
  }
}
// ===================== РАСЧЁТЫ АГС-17 и ПТРК у ботов =====================
const agsGeo = (() => { const g = new THREE.Group(), M = new THREE.MeshLambertMaterial({ color: 0x3a3f35 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.5), M); b.position.y = 0.42; g.add(b);
  const br = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), M); br.rotation.x = Math.PI / 2; br.position.set(0, 0.44, -0.45); g.add(br);
  const dr = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.09, 12), M); dr.rotation.z = Math.PI / 2; dr.position.set(0.15, 0.38, -0.05); g.add(dr);
  for (const [x, z, rx, rz] of [[-0.25, -0.2, 0.4, 0.5], [0.25, -0.2, 0.4, -0.5], [0, 0.35, -0.7, 0]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.6, 0.03), M); l.position.set(x * 0.8, 0.2, z * 0.8); l.rotation.set(rx, 0, rz); g.add(l); }
  return g; })();
function setupHeavy() {
  for (const m of B.heavy || []) if (m.mesh) scene.remove(m.mesh);
  B.heavy = [];
  if (B.op || B.match || !B.pvp) return;
  for (const team of ['h', 'r']) {
    const own = units.filter((u) => u.team === team && u.alive && !isBot(u) && !u.nest && !u.mortar && !u.veh && !u.recon);
    // ПТРК: один гранатомётчик получает комплекс с 3 ракетами
    const at = own.find((u) => u.cls === 'rpg' && !u.ptrk);
    if (at) { at.ptrk = 3; at.ptT = B.t + rnd(20, 40); B.heavy.push({ kind: 'ptrk', u: at }); }
    // АГС-17: два стрелка одного отделения (не отделения игрока)
    const bySq = new Map(); for (const u of own) { if (u.cls !== 'rifle' || !u.squad || u.squad === PL.squad || u.squad.player || u.ptrk) continue; if (!bySq.has(u.squad)) bySq.set(u.squad, []); bySq.get(u.squad).push(u); }
    let pair = [...bySq.values()].find((a) => a.length >= 2);
    if (!pair) { const rf = own.filter((u) => (u.cls === 'rifle' || u.cls === 'medic' || u.cls === 'mg') && !u.ptrk && (!u.squad || u.squad !== PL.squad)); if (rf.length >= 2) { rf.sort((a, b) => a.pos.distanceTo(rf[0].pos) - b.pos.distanceTo(rf[0].pos)); pair = [rf[0], rf[1]]; } }
    if (!pair) for (const u of own) { if (u.cls !== 'rifle' || u.ptrk || !u.squad || u.squad === PL.squad) continue; const mate = own.find((x) => x !== u && x.squad === u.squad && (x.cls === 'rifle' || x.cls === 'medic') && !x.ptrk); if (mate) { pair = [u, mate]; break; } }
    if (pair) { const m = { kind: 'ags', crew: [pair[0], pair[1]], n: 87, burst: 0, bT: 0, cool: B.t + rnd(30, 50), mesh: agsGeo.clone(), tgt: null };
      m.mesh.visible = false; scene.add(m.mesh); pair[0].ags = m; pair[1].ags = m; pair[0].vog = 0; pair[1].vog = 0; B.heavy.push(m); }
  }
}
function heavyTick(dt) {
  B.hvT = (B.hvT || 0) - dt; const slow = B.hvT <= 0; if (slow) B.hvT = 0.5;
  for (const m of B.heavy) {
    if (m.kind === 'ptrk') {
      const u = m.u; if (!slow || !u.alive || u.down || u.ptrk <= 0 || u.veh || B.t < u.ptT) continue;
      const eye = u.pos.clone(); eye.y += 1.3; const foe = enemyTeam(u.team);
      let best = null, bd = 1e9;
      for (const v of VEH) { if (!v.alive || v.team !== foe || (flying(v) && (Math.abs(v.sp) > 12 || v.alt > 60))) continue; const d = v.pos.distanceTo(u.pos); if (d < 120 || d > 1800 || d > bd) continue; if (!los(eye, _v.set(v.pos.x, v.pos.y + 1.4, v.pos.z), v, null)) continue; best = v; bd = d; }
      if (!best && Math.random() < 0.35) for (const [e, q] of TK[u.team]) { if (!e.alive || e.veh || !(e.nest || e.cls === 'hmg' || e.cls === 'mg') || B.t - q.t > 25) continue; const d = q.pos.distanceTo(u.pos); if (d < 150 || d > 1300 || d > bd) continue; if (!los(eye, _v.set(e.pos.x, e.pos.y + 0.9, e.pos.z), null, null)) continue; best = e; bd = d; }
      if (!best) continue;
      const tp = best.pos.clone(); tp.y += best.K ? 1.2 : 0.9;
      u.yaw = faceYaw(tp.x - u.pos.x, tp.z - u.pos.z); u.crouchT = 3; u.cool = 6; u.firedT = B.t; u.mv = 0;
      launchPtrk(eye.addScaledVector(_v.copy(tp).sub(eye).normalize(), 0.8), _v.copy(tp).sub(u.pos).setY(tp.y - u.pos.y - 1.3).normalize().add(_v2.set(0, 0.03, 0)).normalize(), u.team, false, u, best);
      u.ptrk--; u.ptT = B.t + rnd(22, 34);
      continue;
    }
    // АГС-17
    const cr = m.crew.filter((c) => c.alive && !c.down && !c.veh);
    const g = cr[0];
    if (!g) { m.mesh.visible = false; continue; }
    const still = g.vel.lengthSq() < 0.5 || m.burst > 0;
    if (!still) { if (B.t - (m.stillT || 0) > 4) m.mesh.visible = false; continue; }
    m.stillT = B.t;
    if (m.burst > 0) { g.vel.set(0, 0, 0); g.st = Math.max(g.st, 0.4); }
    if (!m.mesh.visible) { m.mesh.visible = true; m.mesh.position.set(g.pos.x - Math.sin(g.yaw) * 0.9, terrainH(g.pos.x - Math.sin(g.yaw) * 0.9, g.pos.z - Math.cos(g.yaw) * 0.9), g.pos.z - Math.cos(g.yaw) * 0.9); m.mesh.rotation.y = g.yaw; m.dep = B.t; }
    g.crouchT = Math.max(g.crouchT || 0, 0.6);
    if (m.burst > 0) {
      m.bT -= dt; if (m.bT > 0 || !m.tgt) continue;
      m.bT = 0.32; m.burst--; m.n--;
      const org = m.mesh.position.clone(); org.y += 0.45;
      const tp = m.tgt.clone().add(_v.set(gauss() * 6, 0, gauss() * 6)); tp.y = terrainH(tp.x, tp.z) + 0.3;
      launchGL(org, tp.clone().sub(org).normalize(), g.team, false, g, tp, 185);
      g.firedT = B.t; g.yaw = faceYaw(tp.x - g.pos.x, tp.z - g.pos.z); m.mesh.rotation.y = g.yaw;
      if (m.burst === 0) m.cool = B.t + rnd(7, 13);
      continue;
    }
    if (!slow || m.n <= 0 || B.t < m.cool || B.t - m.dep < 3) continue;
    // цель: скопление известных противников 120–1200 м; приоритет — расчёты и пулемёты
    let best = null, bs = 0;
    for (const [e, q] of TK[g.team]) {
      if (!e.alive || e.isPlayer && !PL.alive || B.t - q.t > 20) continue; const d = q.pos.distanceTo(g.pos); if (d < 120 || d > 1200) continue;
      let sc = 1 + (e.nest || e.mortar || e.cls === 'mg' || e.cls === 'hmg' ? 2 : 0);
      for (const [e2, q2] of TK[g.team]) if (e2 !== e && e2.alive && B.t - q2.t < 20 && q2.pos.distanceTo(q.pos) < 25) sc++;
      if (sc > bs) { bs = sc; best = q.pos; }
    }
    if (!best) continue;
    m.tgt = best.clone(); m.burst = Math.min(m.n, 5 + (Math.random() * 3 | 0)); m.bT = 0.5;
    if (isFriend(g.team) && Math.random() < 0.5) feed('Расчёт АГС: накрываем кв. ' + grid(best) + ' (' + Math.round(best.distanceTo(g.pos)) + ' м)', 'me');
    else if (!isFriend(g.team) && PL.alive && best.distanceTo(PL.pos) < 40 && Math.random() < 0.6) feed('По нам работает АГС противника! Сменить позицию!', 'bad');
  }
}
// ===================== ДРОНЫ: разведчик и FPV (у игрока и у ботов) =====================
const FPV_N = 3;   // столько FPV каждого вида (кумулятивных и фугасных) выдаётся в начале боя и из ящика
function fpvBtns() { const a = $('fpvTxt'), b = $('fpvHTxt'); if (a) a.textContent = 'FPV КУМ ' + DRN.fpvN; if (b) b.textContent = 'FPV ФУГ ' + DRN.fpvH; }
const DRN = { on: null, air: [], batt: 150, fpvN: FPV_N, fpvH: FPV_N, alt: 75, aiT: { h: 90, r: 70 }, aiF: { h: 70, r: 70 }, aiN: { h: 10, r: 10 } };
const _dq = new V3();
function segT(c, r, p0, p1) {   // параметр пересечения отрезка со сферой (или null)
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z, fx = p0.x - c.x, fy = p0.y - c.y, fz = p0.z - c.z;
  const a = dx * dx + dy * dy + dz * dz, bq = 2 * (fx * dx + fy * dy + fz * dz), cq = fx * fx + fy * fy + fz * fz - r * r, D = bq * bq - 4 * a * cq;
  if (D < 0 || a < 1e-9) return null; const t = (-bq - Math.sqrt(D)) / (2 * a); return t >= 0 && t <= 1 ? t : null;
}
const drM = new THREE.MeshLambertMaterial({ color: 0x2b2e2a }), drR = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.35 });
function droneMesh(fpv) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(fpv ? 0.22 : 0.3, 0.09, fpv ? 0.28 : 0.3), drM); g.add(body);
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.32), drM); arm.position.set(x * 0.11, 0, z * 0.11); arm.rotation.y = x * z > 0 ? -Math.PI / 4 : Math.PI / 4; g.add(arm);
    const rot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.005, 12), drR); rot.position.set(x * 0.22, 0.05, z * 0.22); g.add(rot);
  }
  if (fpv) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8), new THREE.MeshLambertMaterial({ color: 0x4b5636 })); w.rotation.x = Math.PI / 2; w.position.set(0, -0.07, -0.05); g.add(w); }
  return g;
}
function droneAdd(kind, team, pos, owner) {
  const d = { kind, team, pos: pos.clone(), vel: new V3(), yaw: 0, t: 0, hp: 1, mesh: droneMesh(kind === 'fpv'), owner: owner || null, dead: false, buzzT: 0 };
  d.mesh.position.copy(pos); scene.add(d.mesh); DRN.air.push(d); return d;
}
function droneRemove(d) { d.dead = true; scene.remove(d.mesh); const i = DRN.air.indexOf(d); if (i >= 0) DRN.air.splice(i, 1); if (DRN.on && DRN.on.d === d) droneExit(); }
function droneDown(d, byPl) {
  if (d.dead) return;
  SS.spawnPuff(d.pos, 0x3a3a36, 0.4, 1.6, 4, 0.6, 0.2); sparks(d.pos.clone(), 6, 0.4);
  if (d.kind === 'fpv') explode(d.pos.clone(), d.he ? 1 : 0.6, { by: byPl ? 'player' : '', weap: 'grenade', ground: false });
  if (byPl) { feed('Дрон противника сбит!', 'me'); B.kc = B.kc || {}; } else if (d.team === PL.team) feed(d.kind === 'fpv' ? 'Наш FPV сбит' : 'Наш разведдрон сбит', 'bad');
  droneRemove(d);
}
// --- управление дроном игрока ---
HOOK.droneOn = () => !!DRN.on;
HOOK.droneVZ = (v) => { DRN.vz = v; };
HOOK.droneBtn = function (kind) {
  const he = kind === 'fpvh'; if (he) kind = 'fpv';   // фугасный — по пехоте
  if (!B.active || !PL.alive) return;
  if (DRN.on) { if (DRN.on.kind === 'rec') droneExit(); return; }
  if (PL.downed) { feed('Вы тяжело ранены — не до дрона', 'bad'); return; }
  if (B.veh) { feed('Из машины дрон не запустить', 'bad'); return; }
  if (B.mounted || B.mortarMode) { feed('Сначала отойдите от орудия', 'bad'); return; }
  SS.setAim('hip');   // иначе картинка с дрона остаётся в прицеле
  if (kind === 'rec' && DRN.batt <= 5) { feed('Разведдрон: батарея разряжена', 'bad'); return; }
  if (kind === 'fpv' && (he ? DRN.fpvH : DRN.fpvN) <= 0) { feed((he ? 'Фугасные' : 'Кумулятивные') + ' FPV кончились — пополнение в ящике', 'bad'); return; }
  const p = camera.position.clone(); p.y += 1.5; p.x += Math.sin(P.yaw) * -1; p.z += Math.cos(P.yaw) * -1;
  const d = droneAdd(kind, PL.team, p, PL);
  if (kind === 'fpv') { d.he = he; if (he) DRN.fpvH--; else DRN.fpvN--; fpvBtns(); d.vel.set(-Math.sin(P.yaw), 0.3, -Math.cos(P.yaw)).multiplyScalar(12); }
  DRN.on = { d, kind, py: P.yaw, pp: P.pitch, hp0: PL.hp, fireT: 0 };
  P.pitch = kind === 'rec' ? -0.6 : -0.1;
  document.body.classList.add('drone'); droneHud();
  feed(kind === 'rec' ? 'Разведдрон в воздухе: джойстик — полёт, обзор — камера, ОГОНЬ — целеуказание. Повторно «ДРОН» — посадка.' : (he ? 'Фугасный FPV (по пехоте)' : 'Кумулятивный FPV (по технике)') + ': обзор — направление, джойстик вперёд/назад — скорость. Врезайтесь в цель' + (he ? ' или жмите «ОГОНЬ» — подрыв в воздухе' : '!'), 'me');
};
function droneClear() {
  if (DRN.on) droneExit(); for (const d of DRN.air.slice()) droneRemove(d);
  DRN.batt = 150; DRN.fpvN = DRN.fpvH = FPV_N; fpvBtns(); DRN.alt = 75; DRN.vz = 0; DRN.aiT = { h: rnd(80, 120), r: rnd(55, 90) }; DRN.aiF = { h: rnd(55, 95), r: rnd(55, 95) }; DRN.aiN = { h: 10, r: 10 };
}
function droneExit() {
  const o = DRN.on; if (!o) return; DRN.on = null;
  P.yaw = o.py; P.pitch = o.pp; DRN.vz = 0; document.body.classList.remove('drone'); const h = $('droneHud'); if (h) h.hidden = true;
  if (o.d && !o.d.dead && o.d.kind === 'rec') { droneRemove(o.d); feed('Дрон на посадке', 'me'); }
}
function droneHud() {
  let h = $('droneHud'); if (!h) { h = document.createElement('div'); h.id = 'droneHud'; document.body.appendChild(h); }
  const o = DRN.on; if (!o) { h.hidden = true; return; }
  const d = o.d, agl = Math.round(d.pos.y - terrainH(d.pos.x, d.pos.z)), far = Math.round(Math.hypot(d.pos.x - PL.pos.x, d.pos.z - PL.pos.z));
  h.hidden = false; h.innerHTML = (o.kind === 'rec' ? 'РАЗВЕДДРОН · батарея ' + Math.round(DRN.batt) + ' с · держит ' + Math.round(DRN.alt) + ' м' : 'FPV · ' + (d.he ? 'ФУГАС' : 'КУМУЛЯТИВ') + ' · ' + Math.round(d.vel.length() * 3.6) + ' км/ч') + ' · выс. ' + agl + ' м · ' + far + ' м от вас' + (far > (o.kind === 'fpv' ? 850 : 650) ? ' · <b>СЛАБЫЙ СИГНАЛ</b>' : '') + (o.kind === 'rec' ? '' : ' · заряд ' + Math.max(0, Math.round(55 - d.t)) + ' с') + '<i></i>';
}
function droneMark() {   // целеуказание с дрона: точка под маркой — для миномётов и пулемётов
  const o = DRN.on, d = o.d; _dq.set(0, 0, -1).applyQuaternion(camera.quaternion);
  const R = aimRange(d.pos, _dq, 900), pt = d.pos.clone().addScaledVector(_dq, R);
  let n = 0; for (const u of units) if (u.alive && !u.down && u.team !== PL.team && Math.hypot(u.pos.x - pt.x, u.pos.z - pt.z) < 30) { share(PL.team, u, null); n++; }
  if (n) designate(PL.team, pt, 'с дрона');
  SS.sfx && SS.sfx('click', 0.6);
  feed('Дрон: кв. ' + grid(pt) + (n ? ' — противник ' + n + ' чел., миномётам и пулемётам: огонь по точке!' : ' — противника не видно'), n ? 'me' : '');
}
function droneTick(dt) {
  // дрон игрока
  const o = DRN.on;
  if (o) {
    const d = o.d;
    if (d.dead || !PL.alive || PL.hp < o.hp0 - 8) { if (PL.hp < o.hp0 - 8 && PL.alive) feed('Вас ранило — управление дроном потеряно!', 'bad'); if (!d.dead && d.kind === 'rec') droneRemove(d); else if (!d.dead) d.lost = true; droneExit(); }
    else {
      o.hp0 = Math.max(o.hp0, PL.hp);
      const far = Math.hypot(d.pos.x - PL.pos.x, d.pos.z - PL.pos.z), gh = terrainH(d.pos.x, d.pos.z);
      if (o.kind === 'rec') {
        DRN.batt -= dt; P.pitch = clamp(P.pitch, -1.5, 0.25);
        const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), mx = o.mx || 0, my = o.my || 0, sp = 16;
        d.vel.x = lerp(d.vel.x, (mx * cy - my * sy) * sp, Math.min(1, dt * 2)); d.vel.z = lerp(d.vel.z, (-mx * sy - my * cy) * sp, Math.min(1, dt * 2));
        const vz = clamp((DRN.vz || 0) + (o.kz || 0), -1, 1); if (vz) DRN.alt = clamp(DRN.alt + vz * 14 * dt, 10, 150);
        d.vel.y = lerp(d.vel.y, clamp((gh + DRN.alt - d.pos.y) * 0.8, -8, 8), Math.min(1, dt * 2));
        d.pos.addScaledVector(d.vel, dt);
        if (far > 800) { const k = 800 / far; d.pos.x = PL.pos.x + (d.pos.x - PL.pos.x) * k; d.pos.z = PL.pos.z + (d.pos.z - PL.pos.z) * k; }
        // автоматическое обнаружение: всё, что видно в кадре с дрона
        if ((o.spT = (o.spT || 0) - dt) <= 0) { o.spT = 1; _dq.set(0, 0, -1).applyQuaternion(camera.quaternion);
          for (const u of units) { if (!u.alive || u.down || u.team === PL.team || vHid(u)) continue; const dx = u.pos.x - d.pos.x, dy = u.pos.y + 1 - d.pos.y, dz = u.pos.z - d.pos.z, L = Math.hypot(dx, dy, dz); if (L > 450) continue; if ((dx * _dq.x + dy * _dq.y + dz * _dq.z) / L < 0.82) continue; if (smokeBetween(d.pos, _v.set(u.pos.x, u.pos.y + 1, u.pos.z))) continue; if (!los(d.pos, _v.set(u.pos.x, u.pos.y + 1, u.pos.z), null, null)) continue; share(PL.team, u, null); } }
        if (DRN.batt <= 0) { feed('Разведдрон: батарея села — посадка', 'bad'); droneExit(); }
      } else {
        // FPV: летит туда, куда смотрит камера; джойстик — газ
        const tgtSp = clamp(26 + (o.my || 0) * 12, 12, 40);
        _dq.set(0, 0, -1).applyQuaternion(camera.quaternion); { const vz = clamp((DRN.vz || 0) + (o.kz || 0), -1, 1); if (vz) { _dq.y += vz * 0.45; _dq.normalize(); } }
        const cur = d.vel.length(), ns = lerp(cur, tgtSp, Math.min(1, dt * 1.5));
        const prevY = Math.atan2(-d.vel.x, -d.vel.z); d.vel.lerp(_dq.multiplyScalar(ns), Math.min(1, dt * 4)); o.turn = angDiff(Math.atan2(-d.vel.x, -d.vel.z), prevY) / Math.max(dt, 1e-3);
        _v2.copy(d.pos); d.pos.addScaledVector(d.vel, dt); d.t += dt;
        if (far > 1100 || d.t > 55) { feed('FPV: потеря сигнала', 'bad'); d.lost = true; droneExit(); }
        else if (fpvHit(d, _v2, d.pos)) { droneExit(); }
      }
      d.mesh.position.copy(d.pos);
      if ((o.hudT = (o.hudT || 0) - dt) <= 0) { o.hudT = 0.25; droneHud(); }
    }
  }
  // дроны в воздухе: ИИ, звук, падение потерявших связь
  for (let i = DRN.air.length - 1; i >= 0; i--) {
    const d = DRN.air[i]; if (d.dead) continue;
    d.mesh.visible = !(DRN.on && DRN.on.d === d);
    d.mesh.children.forEach((c, k) => { if (k > 0 && c.geometry && c.geometry.type === 'CylinderGeometry' && c.material === drR) c.rotation.y += dt * 60; });
    if (d.lost) { d.vel.y -= 9.8 * dt; _v2.copy(d.pos); d.pos.addScaledVector(d.vel, dt); d.mesh.position.copy(d.pos); if (d.pos.y < terrainH(d.pos.x, d.pos.z)) { if (d.kind === 'fpv') fpvHit(d, _v2, d.pos, true); else droneRemove(d); } continue; }
    if (d.ai) droneAI(d, dt);
    // жужжание рядом с игроком
    const dp = d.pos.distanceTo(camera.position);
    if (dp < 140 && (d.buzzT -= dt) <= 0 && !(DRN.on && DRN.on.d === d)) { d.buzzT = 0.45; const AC = SS.getAC(); if (AC) SS.noiseHit(AC.currentTime, 0.5, 'bandpass', d.kind === 'fpv' ? 420 : 260, clamp(9 / (dp + 6), 0.02, 0.5), 8); }
    // по дрону стреляют те, кто его видит (особенно низко летящий)
    if ((d.shT = (d.shT || 0) - dt) <= 0) { d.shT = 1;
      const agl = d.pos.y - terrainH(d.pos.x, d.pos.z);
      for (const u of units) { if (!u.alive || u.down || u.team === d.team || u.veh) continue; const L = u.pos.distanceTo(d.pos); if (L > 160) continue;
        if (Math.random() < (d.kind === 'fpv' ? 0.011 : 0.035) * (agl < 40 ? 1.6 : agl > 65 ? 0.35 : 1) * (160 - L) / 160) { u.yaw = Math.atan2(-(d.pos.x - u.pos.x), -(d.pos.z - u.pos.z)); u.firedT = B.t; if (Math.random() < 0.5) { droneDown(d, false); if (isFriend(u.team)) feed(clsName(u.cls) + ': дрон сбит!', 'me'); else if (d.team === PL.team) feed('Противник сбил наш дрон', 'bad'); break; } } }
    }
  }
  if (!B.op && !B.match && B.pvp && !B.over && S.aiVeh !== false) for (const tm of ['h', 'r']) { if (B.t > DRN.aiT[tm]) { DRN.aiT[tm] = B.t + rnd(80, 130); aiDroneLaunch(tm); } }
  // FPV-расчёты: отдельный запас и ритм, бьют по технике и пулемётам, которые видит своя сторона
  if (!B.op && B.pvp && !B.over && S.aiVeh !== false && (!B.match || (ADVM() && B.match.phase === 'live'))) for (const tm of ['h', 'r']) if (B.t > DRN.aiF[tm]) DRN.aiF[tm] = B.t + (DRN.aiN[tm] > 0 && aiFpvLaunch(tm) ? rnd(55, 95) : rnd(12, 20));
}
function fpvHit(d, p0, p1, fall) {
  let hit = null;
  const gy = terrainH(p1.x, p1.z); if (p1.y <= gy + 0.2) hit = p1.clone().setY(gy + 0.2);
  if (!hit && staticHit(p0, p1) != null) hit = p1.clone();
  let veh = null; if (!hit && VEH.length) { const vh = vehSeg(p0, p1, null); if (vh) { hit = new V3().lerpVectors(p0, p1, vh.t); veh = vh.v; } }
  if (!hit) for (const u of units) { if (!u.alive || u.team === d.team) continue; if (Math.abs(u.pos.x - p1.x) < 1.2 && Math.abs(u.pos.z - p1.z) < 1.2 && p1.y - u.pos.y < 2.2 && p1.y > u.pos.y - 0.3) { hit = p1.clone(); break; } }
  if (!hit && d.team !== PL.team && PL.alive && Math.hypot(PL.pos.x - p1.x, PL.pos.z - p1.z) < 1.2 && Math.abs(camera.position.y - 0.6 - p1.y) < 1.4) hit = p1.clone();
  if (!hit) return false;
  fpvBoom(d, hit, veh, fall); return true;
}
// Подрыв FPV: кумулятивная БЧ от ПГ-7. Прямое попадание бьёт броню струёй, подрыв вплотную (до 2,5 м) — слабее, дальше — только осколки.
function fpvBoom(d, pt, veh, fall) {
  const byPl = d.owner === PL; let kd = fall ? 0.55 : 1;
  if (!veh) { let bd = 2.5; for (const v of VEH) { if (!v.alive || v.team === d.team) continue; const q = boxDist(v, pt); if (q < bd) { bd = q; veh = v; } } if (veh) kd *= 1 - bd * 0.2; }
  const was = veh && veh.alive, nm = veh && veh.K.name, n0 = byPl ? units.filter((u) => u.team !== PL.team && u.alive && !u.down).length : 0;
  explode(pt, d.he ? (fall ? 1.8 : d.ai ? 2.1 : 3.2) : fall ? 0.9 : 1.7, { by: byPl ? 'player' : '', owner: byPl ? PL : null, veh, weap: d.he ? 'fpvh' : 'fpv', kd, ground: !veh && pt.y - terrainH(pt.x, pt.z) < 1 });
  if (byPl) { if (!was) { const k = n0 - units.filter((u) => u.team !== PL.team && u.alive && !u.down).length; feed('FPV: подрыв, кв. ' + grid(pt) + (k > 0 ? ' — поражено: ' + k : ''), 'me'); } else if (veh.alive) feed('FPV: ' + nm + ' подбит — осталось ' + Math.max(1, Math.round(veh.hp / veh.K.hp * 100)) + '%. Добейте вторым', 'me'); }
  else if (was && veh.alive) feed('FPV: ' + (isFriend(d.team) ? 'наш дрон попал в ' : 'попадание в наш ') + nm, isFriend(d.team) ? 'me' : 'bad');
  droneRemove(d);
}
// расстояние от точки до корпуса машины
function boxDist(v, p) {
  const b = v.boxes[0], dx = p.x - v.pos.x, dz = p.z - v.pos.z, lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z, ly = p.y - v.pos.y;
  return Math.hypot(Math.max(b.mn[0] - lx, 0, lx - b.mx[0]), Math.max(b.mn[1] - ly, 0, ly - b.mx[1]), Math.max(b.mn[2] - lz, 0, lz - b.mx[2]));
}
const fpvAim = (v, out) => out.set(v.pos.x, v.pos.y + (v.boxes[0].mx[1] - 0.15), v.pos.z);
// подсветка техники противника: рамка, название, дальность. Видимость (рельеф, дома, дым) проверяется раз в 0,35 с; наведения нет
const TMK = new Map();
function techMarks(o, W, H, D, eye, max, skip) {
  const fz = H / 2 / Math.tan(camera.fov * Math.PI / 360); let n = 0;
  for (const v of VEH) {
    if (!v.alive || v.team === PL.team || v === skip) continue;
    fpvAim(v, _v3); const L = _v3.distanceTo(eye); if (L > max || L < 2) continue;
    const p = toScreen(_v3, W, H); if (!p || p[0] < -20 || p[0] > W + 20 || p[1] < -20 || p[1] > H + 20) continue;
    let m = TMK.get(v); if (!m) TMK.set(v, m = { t: -9, ok: false });
    if (Math.abs(B.t - m.t) > 0.35) { m.t = B.t + Math.random() * 0.1; fpvAim(v, _v3); m.ok = !smokeBetween(eye, _v3) && (los(eye, _v3, skip || null, v) || (_v3.y += 0.7, los(eye, _v3, skip || null, v))); }   // видна хотя бы крыша
    if (!m.ok) continue; n++;
    const s = clamp(v.K.len * 0.55 * fz / L, 11 * D, 90 * D), q = s * 0.4, y = p[1] + 0.9 * fz / L, near = L < 150; o.save(); o.strokeStyle = near ? '#ff6b52' : '#ffd76a'; o.lineWidth = 2 * D; o.beginPath();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { o.moveTo(p[0] + a * s, y + b * (s * 0.7 - q)); o.lineTo(p[0] + a * s, y + b * s * 0.7); o.lineTo(p[0] + a * (s - q), y + b * s * 0.7); } o.stroke();
    o.font = '600 ' + 10 * D + 'px sans-serif'; o.textAlign = 'center'; const t = v.K.short + ' · ' + Math.round(L) + ' м', w = o.measureText(t).width + 8 * D, ty = y - s * 0.7 - 6 * D;
    o.fillStyle = 'rgba(10,14,10,.55)'; o.fillRect(p[0] - w / 2, ty - 10 * D, w, 13 * D); o.fillStyle = near ? '#ff8a70' : '#ffd76a'; o.fillText(t, p[0], ty); o.restore();
  }
  return n;
}
// картинка с FPV: рамки техники и помехи на краю связи; игроку в технике — метка летящего на него дрона
function droneOverlay(o, W, H, D) {
  const on = DRN.on;
  if (on && !on.d.dead) {
    const d = on.d, far = Math.hypot(d.pos.x - PL.pos.x, d.pos.z - PL.pos.z); techMarks(o, W, H, D, d.pos, on.kind === 'fpv' ? 500 : 450, null);
    const ns = on.kind === 'fpv' ? clamp((far - 780) / 320, 0, 1) : 0;
    if (ns > 0) { o.save(); for (let i = 0; i < 6 + ns * 50; i++) { o.fillStyle = 'rgba(' + (Math.random() < 0.5 ? '235,240,235' : '20,24,22') + ',' + (0.1 + ns * 0.4) + ')'; o.fillRect(Math.random() * W, Math.random() * H, rnd(20, 220) * D, rnd(1, 3) * D); } o.restore(); }
    return;
  }
  if (!PL.alive || on) return;
  for (const d of DRN.air) {
    if (d.kind !== 'fpv' || d.team === PL.team || !d.ai) continue; const mine = B.veh && d.ai.tgt === B.veh.v, L = d.pos.distanceTo(camera.position); if (L > (mine ? 320 : 120)) continue;
    const p = toScreen(d.pos, W, H), c = mine ? '#ff6b52' : 'rgba(255,170,120,.85)'; o.save(); o.strokeStyle = o.fillStyle = c; o.lineWidth = 2 * D; o.font = '700 ' + 11 * D + 'px sans-serif'; o.textAlign = 'center'; o.shadowColor = '#000'; o.shadowBlur = 4 * D;
    if (p && p[0] > 0 && p[0] < W && p[1] > 0 && p[1] < H) { const s = 9 * D; o.beginPath(); o.moveTo(p[0], p[1] - s); o.lineTo(p[0] + s, p[1]); o.lineTo(p[0], p[1] + s); o.lineTo(p[0] - s, p[1]); o.closePath(); o.stroke(); o.fillText('FPV ' + Math.round(L) + ' м', p[0], p[1] - s - 4 * D); }
    else if (mine) { const a = angDiff(faceYaw(d.pos.x - camera.position.x, d.pos.z - camera.position.z), camera.rotation.y), x = W / 2 - Math.sin(a) * W * 0.3; o.fillText((Math.abs(a) > 2.2 ? '▼ СЗАДИ' : a > 0 ? '◀ СЛЕВА' : 'СПРАВА ▶') + ' · FPV ' + Math.round(L) + ' м' + (B.veh.v.smk > 0 ? ' · дайте дым' : ''), x, H * 0.3); }
    o.restore();
  }
}
// --- дроны ботов: штаб поднимает разведчика над передним краем противника, иногда — FPV по технике и расчётам ---
function aiDroneLaunch(team) {
  const foe = enemyTeam(team), own = teamMed(team), en = teamMed(foe); if (!own || !en) return;
  if (DRN.air.filter((d) => d.team === team && d.ai).length >= 2) return;
  const me = isFriend(team);
  const mid = new V3(lerp(own.x, en.x, 0.75), 0, lerp(own.z, en.z, 0.75)); mid.y = terrainH(mid.x, mid.z) + 60;
  const p = new V3(own.x, terrainH(own.x, own.z) + 20, own.z);
  const d = droneAdd('rec', team, p, null); d.ai = { mode: 'rec', spot: mid, until: B.t + rnd(70, 100) };
  if (!me) feed('Над нами разведдрон противника — сейчас наведёт миномёты! Сбейте его', 'bad'); else feed('Наш разведдрон работает над передним краем противника', 'me');
}
function droneAI(d, dt) {
  const A = d.ai;
  if (A.mode === 'rec') {
    const home = B.t > A.until, goal = home ? teamMed(d.team) || d.pos : A.spot;
    const gx = goal.x + (home ? 0 : Math.sin(B.t * 0.2) * 40), gz = goal.z + (home ? 0 : Math.cos(B.t * 0.2) * 40), gy = terrainH(gx, gz) + 60;
    _v.set(gx - d.pos.x, gy - d.pos.y, gz - d.pos.z); const L = _v.length();
    d.vel.lerp(_v.multiplyScalar(Math.min(14, L) / Math.max(L, 1e-3)), Math.min(1, dt)); d.pos.addScaledVector(d.vel, dt); d.mesh.position.copy(d.pos);
    if (home && L < 20) { droneRemove(d); return; }
    if ((A.spT = (A.spT || 0) - dt) <= 0) { A.spT = 1.5; for (const u of units) { if (!u.alive || u.down || u.team === d.team || vHid(u)) continue; if (Math.hypot(u.pos.x - d.pos.x, u.pos.z - d.pos.z) > 160) continue; if (smokeBetween(d.pos, u.pos)) continue; share(d.team, u, null); }
      if (PL.alive && PL.team !== d.team && !B.veh && Math.hypot(PL.pos.x - d.pos.x, PL.pos.z - d.pos.z) < 160 && P.stance < 2) share(d.team, PL, null); }
    return;
  }
  // FPV
  const t = A.tgt, alive = t && (t.K ? t.alive : t.alive && !t.down);
  if (!alive) { d.lost = true; return; }
  const tp = t.K ? fpvAim(t, new V3()) : t.pos.clone().setY(t.pos.y + 0.9), L = d.pos.distanceTo(tp), sp = 34; d.t += dt;
  if (t.K) tp.addScaledVector(t.vel, Math.min(1.5, L / sp));
  const dx = tp.x - d.pos.x, dz = tp.z - d.pos.z, Lh = Math.hypot(dx, dz) || 1;
  // дым перед целью и «Туча» срывают наведение
  if (L < 130 && (A.smT = (A.smT || 0) - dt) <= 0) {
    A.smT = 0.25; A.bl = smokeBetween(d.pos, tp) ? (A.bl || 0) + 0.25 : 0;
    if (A.bl > 0.6) { d.lost = true; if (t === (B.veh && B.veh.v)) feed('FPV потерял вас в дыму!', 'me'); return; }
    if (t.K && !A.smk && L < 95) { A.smk = true; if (t.K.smk && !(B.veh && B.veh.v === t) && (t.crew.drive || t.crew.gun) && Math.random() < 0.3) vehSmoke(t); }
  }
  // подход на высоте над рельефом и деревьями, с 45 м — пикирование на крышу
  if (Lh > 45) { let gy = tp.y; for (const k of [0, 0.5, 1, 1.6]) gy = Math.max(gy, terrainH(d.pos.x + dx / Lh * sp * k, d.pos.z + dz / Lh * sp * k)); _v.set(dx / Lh, clamp((gy + 30 - d.pos.y) * 0.05, -0.5, 0.9), dz / Lh); }
  else _v.set(dx, tp.y - d.pos.y, dz);
  _v.normalize().multiplyScalar(sp);
  d.vel.lerp(_v, Math.min(1, dt * (Lh < 45 ? 5 : 2.5))); _v2.copy(d.pos); d.pos.addScaledVector(d.vel, dt); d.mesh.position.copy(d.pos); d.mesh.rotation.y = Math.atan2(-d.vel.x, -d.vel.z);
  if (fpvHit(d, _v2, d.pos) || d.t > 55) { if (!d.dead) d.lost = true; }
  else if (L < 1.2) fpvBoom(d, d.pos.clone(), t.K ? t : null);
}
// FPV-расчёт: цель — ближняя к своим машина противника (на неё ещё никто не летит), иначе пулемётное гнездо
function aiFpvLaunch(team) {
  const own = teamMed(team), foe = enemyTeam(team); if (!own) return false;
  const mine = DRN.air.filter((d) => d.team === team && d.ai && d.kind === 'fpv'); if (mine.length >= 2) return false;
  const busy = (t) => mine.some((d) => d.ai.tgt === t), me = isFriend(team);
  const vt = VEH.filter((v) => v.alive && !flying(v) && v.team === foe && !busy(v) && !(v.K.air && !v.used) && (!v.fire || v.hp > v.K.hp * 0.3) && Math.hypot(v.pos.x - own.x, v.pos.z - own.z) < 900)
    .sort((a, b) => Math.hypot(a.pos.x - own.x, a.pos.z - own.z) - Math.hypot(b.pos.x - own.x, b.pos.z - own.z));
  let tgt = vt.length ? vt[Math.random() < 0.75 ? 0 : (Math.random() * vt.length) | 0] : null;
  // по машине игрока — не чаще раза в полторы минуты
  if (tgt && B.veh && tgt === B.veh.v) { if (B.t < (DRN.plT || 0)) tgt = vt.find((v) => v !== tgt) || null; else DRN.plT = B.t + 90; }
  if (!tgt) { const nests = units.filter((u) => u.alive && !u.veh && u.team === foe && !busy(u) && (u.nest || u.cls === 'hmg' || u.cls === 'mg') && TK[team].has(u) && B.t - TK[team].get(u).t < 40); if (!nests.length || Math.random() < 0.5) return false; tgt = nests[(Math.random() * nests.length) | 0]; }
  // запускают из укрытия позади своих
  const tp = tgt.pos, bl = Math.hypot(own.x - tp.x, own.z - tp.z) || 1, p = new V3(own.x + (own.x - tp.x) / bl * 30 + gauss() * 20, 0, own.z + (own.z - tp.z) / bl * 30 + gauss() * 20); p.y = terrainH(p.x, p.z) + 12;
  const d = droneAdd('fpv', team, p, null); d.ai = { tgt, mode: 'fpv' }; d.he = !tgt.K; DRN.aiN[team]--;
  if (!me && (tgt === (B.veh && B.veh.v) || tgt.team === PL.team)) feed('Над полем FPV-дрон противника — ' + (tgt.K ? 'идёт на ' + tgt.K.name : 'на пулемётчиков') + '! Стреляйте по нему!', 'bad');
  else if (me) feed('Наш FPV пошёл на ' + (tgt.K ? tgt.K.name : 'пулемётный расчёт') + ' противника', 'me');
  return true;
}
// ===== ШТАБ стороны: командование над отделениями =====
// охота за прорвавшимися в тыл (двойки-тройки), переполох при прорыве брони, контратаки обороны, броня из резерва
const STAFF = { h: null, r: null };
function staffInit() { for (const t of ['h', 'r']) STAFF[t] = { thr: [], nextT: 3, catT: 150, n: 0, panicT: 0 }; }
function staffHit(u, sh) {
  const S0 = STAFF[u.team]; if (!S0 || !sh) return;
  if (sh.isPlayer ? (!PL.alive || PL.team === u.team) : (!sh.alive || sh.team === u.team)) return;
  const sp = sh.isPlayer ? PL.pos : sh.pos;
  let q = S0.thr.find((x) => x.e === sh);
  if (!q) { q = { e: sh, pos: sp.clone(), t: B.t, n: 0, hunt: null }; S0.thr.push(q); if (S0.thr.length > 10) S0.thr.shift(); }
  q.pos.copy(sp); q.t = B.t; q.n++;
}
const huntable = (u, team) => u.team === team && u.alive && !u.down && !u.veh && !u.nest && !u.mortar && !u.mortarU && !u.carry && !u.chute && !u.toVeh && (!u.squad || (!u.squad.player && !u.squad.hunter && !u.squad.cat && !u.squad.cveh)) && ['rifle', 'lead', 'mg', 'rpg', 'scout'].includes(u.cls);
function staffTeam(team, cand, name, extra) {
  const S0 = STAFF[team]; S0.n++;
  const g = Object.assign({ id: 'st' + team + S0.n, team, name: name + ' ' + S0.n, members: [], phase: 'bound', route: null, wi: 0, turn: 0, smoked: false, order: 'hold', tactic: 'flank' }, extra);
  for (const m of cand) { if (m.squad) m.squad.members = m.squad.members.filter((x) => x !== m); m.squad = g; g.members.push(m); m.state = m.state === 'camp' ? 'pos' : m.state; m.orderT = 0; }
  staffRoute(g); squads.push(g); return g;
}
// маршрут как у соседнего отделения своей стороны — чтобы обычное командование подхватило группу
function staffRoute(g) { const ref = squads.find((x) => x.team === g.team && x !== g && x.route && x.route.length && !x.hunter && !x.cat); const m0 = g.members.find((m) => m.alive) || g.members[0]; const ec = teamMed(enemyTeam(g.team)); g.route = ref ? ref.route.map((a) => a.slice()) : ec ? [[ec.x, ec.z]] : [[m0.pos.x, m0.pos.z]]; g.wi = ref ? Math.min(ref.wi || 0, g.route.length - 1) : 0; if (ref && ref.goal) g.goal = ref.goal.clone(); }
function staffRelease(g) { g.hunter = false; g.cat = null; g.order = 'hold'; g.phase = 'bound'; g.bm = null; staffRoute(g); g.members.forEach((m) => { m.orderT = 0; }); }
function staffTick(team) {
  const S0 = STAFF[team]; if (!S0 || B.t < S0.nextT || B.over || window.__nostaff) return; S0.nextT = B.t + 2;
  const foe = enemyTeam(team), own = teamMed(team), enC = teamC(foe), me = isFriend(team); if (!own) return;
  const dFront = enC ? Math.hypot(own.x - enC.x, own.z - enC.z) : 0;
  // 1) огонь с тыла/фланга: ближние разворачиваются к стрелку, штаб высылает охотников
  S0.thr = S0.thr.filter((q) => B.t - q.t < 30 && (q.e.isPlayer ? PL.alive : q.e.alive));
  for (const q of S0.thr) {
    const kq = TK[team].get(q.e); if (kq && B.t - kq.t < 5) { q.t = Math.max(q.t, kq.t); q.pos.copy(kq.pos); }   // пока цель видят свои — охота продолжается
    // тыл/глубокий фланг: проекция стрелка на ось «мы → противник» меньше половины расстояния до фронта
    const rear = !enC || dFront < 30 || ((q.pos.x - own.x) * (enC.x - own.x) + (q.pos.z - own.z) * (enC.z - own.z)) / dFront < dFront * 0.45;
    if (B.t - q.t < 6) for (const u of units) {
      if (u.team !== team || !u.alive || u.down || u.veh || Math.hypot(u.pos.x - q.pos.x, u.pos.z - q.pos.z) > (rear ? 160 : 90)) continue;
      if (u.aw) know(u, q.e, 2); if (!u.fear) u.fear = new V3(); u.fear.copy(q.pos); u.fearT = B.t;
    }
    if (q.hunt) {
      const g = q.hunt, al = g.members.filter((m) => m.alive && !m.down);
      if (!al.length || B.t - q.t > 25) { if (al.length) staffRelease(g); q.hunt = null; if (me && al.length) feed(g.name + ': цель потеряна, возвращаемся', 'me'); continue; }
      if (!g.bm && B.t > (g.reT || 0)) { g.reT = B.t + 8; boundMove(g, q.pos.clone(), null); }
      continue;
    }
    if (!rear || q.n < 2 || S0.thr.filter((x) => x.hunt).length >= 2) continue;   // не больше двух групп охотников разом — оборону не оголяем
    const cand = units.filter((u) => huntable(u, team)).map((u) => [u, Math.hypot(u.pos.x - q.pos.x, u.pos.z - q.pos.z)]).filter((a) => a[1] > 12 && a[1] < 500).sort((a, b) => a[1] - b[1]).slice(0, 3).map((a) => a[0]);
    if (cand.length < 2) continue;
    const g = staffTeam(team, cand, 'Охотники', { hunter: true, order: 'hunt' }); q.hunt = g;
    for (const m of cand) know(m, q.e, 2);
    // заходим не в лоб: с фланга, со смещением ~35 м
    const c = cand.reduce((a, m) => a.add(m.pos), new V3()).divideScalar(cand.length), dx = q.pos.x - c.x, dz = q.pos.z - c.z, L = Math.hypot(dx, dz) || 1, sd = Math.random() < 0.5 ? -1 : 1;
    boundMove(g, new V3(q.pos.x - dz / L * 35 * sd - dx / L * 20, 0, q.pos.z + dx / L * 35 * sd - dz / L * 20), null);
    if (me) cmdSay('Противник у нас в тылу, кв. ' + grid(q.pos) + '! ' + g.name + ' (' + cand.length + ' чел.) — обойти и уничтожить, остальным — развернуться и прикрыть!');
    else feed(q.e.isPlayer ? 'Противник заметил вас в тылу — к вам выдвигается группа охотников!' : 'Противник разворачивает группу на зачистку тыла', q.e.isPlayer ? 'bad' : 'me');
  }
  // 2) броня противника ворвалась на позиции: гранатомётчики — по ней, остальные — по укрытиям
  for (const v of VEH) {
    if (!v.alive || v.team !== foe || (!v.crew.gun && !(B.veh && B.veh.v === v))) continue;
    let near = 0;
    for (const u of units) {
      if (u.team !== team || !u.alive || u.down || u.veh) continue;
      const d = Math.hypot(u.pos.x - v.pos.x, u.pos.z - v.pos.z);
      if (u.cls === 'rpg' && d < 260) { const cg = v.crew.gun || v.crew.drive || (B.veh && B.veh.v === v ? PL : null); if (cg && u.aw) know(u, cg, 2); }
      else if (d < 50) { near++; if (!u.fear) u.fear = new V3(); u.fear.copy(v.pos); u.fearT = B.t; u.supp = Math.max(u.supp, 3); }
    }
    if (near >= 2 && B.t > S0.panicT) { S0.panicT = B.t + 30; if (me) cmdSay('Броня противника на позициях! Гранатомётчики — по ней, остальные — в укрытия, отсечь пехоту!'); else feed('Переполох у противника: ' + v.K.name + ' ворвался на позиции', 'me'); }
  }
  if (B.match) return;
  // 3а) поддержка наступления: на подходе под огнём — дымовые мины стеной между нами и рубежом и налёт по пулемётам, под дымом — бросок
  const atkT = WALL() || team === attTeam();
  // передний край — по ударным группам (без миномётов, разведки и тыла)
  let fr = null; if (atkT && enC) { const xs = [], zs = []; for (const u of units) if (u.team === team && u.alive && !u.down && !u.veh && u.squad && !u.squad.static && !u.squad.recon && !u.mortar) { xs.push(u.pos.x); zs.push(u.pos.z); } if (xs.length >= 3) { xs.sort((a, b) => a - b); zs.sort((a, b) => a - b); fr = new V3(xs[xs.length >> 1], 0, zs[zs.length >> 1]); } }
  const dFr = fr ? Math.hypot(fr.x - enC.x, fr.z - enC.z) : 0;
  if (fr && dFr > 150 && dFr < 950 && B.t > (S0.smT || 60) && (S0.smN || 0) < (S0.forceSm ? 7 : 6) && (S0.forceSm || B.t - ((B.dmgT && B.dmgT[team]) || -99) < 10)) {
    S0.forceSm = false;
    S0.smT = B.t + rnd(70, 90); S0.smN = (S0.smN || 0) + 1; S0.smokeUntil = B.t + 48;
    const ax = (enC.x - fr.x) / dFr, az = (enC.z - fr.z) / dFr, k = Math.min(dFr * 0.55, dFr - 120);
    for (let i = -2; i <= 2; i++) B.shells.push({ t: rnd(5, 8) + Math.abs(i) * 0.4, pos: new V3(fr.x + ax * k - az * i * 30 + gauss() * 6, 0, fr.z + az * k + ax * i * 30 + gauss() * 6), team, wh: false, smoke: true, power: 0, weap: 'mortar' });
    // налёт по самым опасным: пулемётам и расчётам, которых видели недавно
    const mgs = [...TK[team].entries()].filter(([e, q]) => B.t - q.t < 30 && (e.isPlayer ? PL.alive : e.alive && !e.down) && (e.nest || e.cls === 'mg' || e.cls === 'hmg' || e.cls === 'sniper')).map(([, q]) => q.pos);
    if (mgs.length) callArtillery(mgs[(Math.random() * mgs.length) | 0], 3, 14, team, rnd(6, 9), 1.6, false, 'mortar');
    if (me) cmdSay('Батарея — дымы по рубежу' + (mgs.length ? ' и налёт по пулемётам' : '') + '! Под дымом — бросок вперёд, не залегать!');
    else feed('Противник ставит миномётами дымовую завесу — готовьтесь к броску!', 'bad');
  }
  // 3б) последний резерв: ударных отделений не осталось и подкреплений не ждём — в бой идут разведка, спешенные экипажи, все свободные
  if (atkT && B.t > 240 && !S0.lastRes && !(B.wd && B.wd[team])) {
    const free = (m) => m.alive && !m.down && !m.veh && !m.mortar && !m.mortarU && !m.nest && !m.chute && !m.carry;
    let combat = 0; for (const g of squads) if (g.team === team && !g.static && !g.recon && !g.player) combat += g.members.filter(free).length;
    const pending = B.campEv && B.campEv.some((e) => !e.done && e.team === team && e.type === 'veh');
    if (combat <= Math.max(5, Math.round(((B.n0 && B.n0[team]) || 20) * 0.22)) && !pending) {
      const cand = units.filter((u) => u.team === team && free(u) && !(u.squad && u.squad.player));
      S0.lastRes = true;
      if (cand.length >= 2) {
        const g = staffTeam(team, cand, 'Последний резерв', { tactic: pickR(['flankL', 'flankR', 'front']) }); S0.lastG = g; S0.smT = 0; S0.forceSm = true;
        if (me) cmdSay('Ударные группы выбиты. ' + g.name + ' (' + cand.length + ' чел.) — вперёд, разведка и экипажи — тоже! Миномёты — прикрыть!');
        else feed('Противник бросает в бой последний резерв — ' + cand.length + ' чел.', 'bad');
      }
    }
  }
  // 3в) последний резерв выбит — остатки (миномётчики, экипажи) отходят: атака выдохлась
  if (atkT && S0.lastRes && !(PL.alive && PL.team === team)) {
    const lg = S0.lastG, gone = !lg || !lg.members.some((m) => m.alive && !m.down);
    if (gone) { S0.lastDeadT = S0.lastDeadT || B.t; if (B.t - S0.lastDeadT > 45 && !B.over) { endBattle(B.side !== team, WALL() ? 'Противник разбит — остатки отошли' : 'Атака выдохлась — остатки противника отошли', true); return; } }
    else S0.lastDeadT = 0;
  }
  // 3) контратака обороны: волна отбита — небольшая группа отбрасывает противника от рубежа
  const defT = !WALL() && team === defTeam();
  if ((defT || WALL()) && !B.fallback && B.t > S0.catT && enC) {
    let aNear = 0; for (const u of units) if (u.team === foe && u.alive && !u.down && Math.hypot(u.pos.x - own.x, u.pos.z - own.z) < 260) aNear++;
    const ks = [...TK[team].entries()].filter(([e, k]) => B.t - k.t < 20 && (e.isPlayer ? PL.alive : e.alive && !e.down)).map(([, k]) => k.pos);
    const ownN = units.filter((u) => u.team === team && u.alive && !u.down).length;
    const mob = B.defPlan === 'подвижная';
    if (aNear <= (mob ? 4 : 2) && ks.length && ks.length <= Math.max(3, ownN * (mob ? 0.75 : 0.5)) && ownN >= (mob ? 6 : 8)) {
      const tgt = ks.reduce((a, p) => (Math.hypot(p.x - own.x, p.z - own.z) < Math.hypot(a.x - own.x, a.z - own.z) ? p : a));
      const cand = units.filter((u) => huntable(u, team)).sort((a, b) => a.pos.distanceTo(tgt) - b.pos.distanceTo(tgt)).slice(0, 4);
      if (cand.length >= 3) {
        S0.catT = B.t + (mob ? rnd(80, 120) : rnd(140, 200));
        const g = staffTeam(team, cand, 'Контратака', { cat: { until: B.t + 75, home: own.clone() }, order: 'cattack' });
        cand.forEach((m) => { m.home0 = m.pos.clone(); });
        boundMove(g, tgt.clone(), null);
        for (const v of VEH) if (v.alive && v.team === team && v.campV && !v.campV.g) v.campV.catT = B.t + 60, v.campV.catP = tgt.clone();
        if (me) cmdSay('Противник выдохся — контратака! ' + g.name + ' (' + cand.length + ' чел.) перекатами вперёд, броня — поддержать огнём!'); else feed('Противник переходит в контратаку!', 'bad');
      } else S0.catT = B.t + 30;
    }
  }
  for (const g of squads) if (g.team === team && g.cat && (B.t > g.cat.until || !g.members.some((m) => m.alive && !m.down))) {
    const home = g.cat.home; staffRelease(g); if (home) boundMove(g, home.clone().add(_v.set(gauss() * 15, 0, gauss() * 10)), null);
    if (me) feed(g.name + ': возвращаемся на рубеж', 'me');
  }
  // 4) броня из резерва: стоит на базе без дела — штаб выводит её на огневую поддержку
  const aiArm = VEH.filter((v) => v.alive && v.team === team && v.campV).length;
  for (const v of VEH) {
    if (aiArm >= 2 || B.t < (S0.resT || 0)) break;   // в бою не больше двух машин под ИИ, резерв — не чаще раза в 90 с
    if (!v.alive || v.team !== team || v.campV || v.crew.drive || v.evacV || (B.veh && B.veh.v === v)) continue;
    if (team === PL.team && v.kind !== 'btr') continue;   // БМП и «Тигр» своей стороны ждут игрока
    const wait = v.kind === 'btr' ? 90 : v.kind === 'tigr' ? 150 : 260;
    if (B.t < wait || (PL.alive && PL.team === team && Math.hypot(PL.pos.x - v.pos.x, PL.pos.z - v.pos.z) < 60)) continue;
    vehCrewAdd(v, 'drive'); if (!v.crew.gun) vehCrewAdd(v, 'gun'); v.campV = { home: v.pos.clone() }; v.crewed = true; S0.resT = B.t + 90;
    if (me) feed('Штаб: ' + v.K.name + ' из резерва — на огневую поддержку', 'me'); else feed('Противник вывел из резерва ' + v.K.name, 'bad');
  }
}
// у противника рядом броня с ПТУР — машина с десантом встаёт заранее, десант спешивается, не дожидаясь, пока сожгут вместе с ним
function armThreat(v) { const en = teamC(enemyTeam(v.team)); return !!en && Math.hypot(v.pos.x - en.x, v.pos.z - en.z) < 700 && VEH.some((o) => o.alive && o.team !== v.team && o.crew.gun && o.K.atgm && o.pos.distanceTo(v.pos) < 1400); }
function campVehDest(v) {
  const C = v.campV; if (!C) return null;
  if (C.g && !C.dropped && v.pass.some((u) => u.squad === C.g) && armThreat(v)) return null;
  if (C.catT && B.t < C.catT && C.catP) { const d0 = Math.hypot(v.pos.x - C.catP.x, v.pos.z - C.catP.z); const st = B.stPush ? 55 : 120; return d0 > st + 20 ? C.catP.clone().lerp(v.pos, st / d0) : null; }   // контратака: подойти на 120 м и поддержать
  if (v.hp < v.K.hp * 0.35 || v.sys.eng < 0.3) return C.home;
  const en = teamC(enemyTeam(v.team)); if (!en) return null;
  const dx = v.pos.x - en.x, dz = v.pos.z - en.z, d = Math.hypot(dx, dz) || 1;
  let stand = (v.kind === 'bmp' ? 230 : v.kind === 'tigr' ? 110 : 160) * (C.g && C.g.members.some((m) => m.veh === v) ? 0.7 : 1);
  // штурм: своя пехота уже на позиции противника, а его там мало — броня подходит вплотную и добивает
  let foeN = 0, ownN = 0; for (const u of units) { if (!u.alive || u.down || u.veh) continue; const d2 = Math.hypot(u.pos.x - en.x, u.pos.z - en.z); if (d2 < 140) { if (u.team === v.team) ownN++; else foeN++; } }
  if (ownN >= 3 && ownN >= foeN * 0.8) { stand = 45; if (!C.asl) { C.asl = true; if (isFriend(v.team)) feed(v.K.name + ': пехота на позиции — броня идёт на штурм!', 'me'); } }
  // броня обороны не обгоняет свою пехоту больше чем на 40 м — поддерживает огнём из-за её спин
  if (!C.asl && !WALL() && !B.match && v.team === defTeam()) { const own = teamMed(v.team); if (own) stand = Math.max(stand, Math.hypot(own.x - en.x, own.z - en.z) - 40); }
  if (d < stand + 15) return null;   // на рубеже: стоим, ведём огонь
  for (let k = stand; k < d; k += 25) { const x = en.x + dx / d * k, z = en.z + dz / d * k; if (terrainH(x, z) > -0.5) return new V3(x, terrainH(x, z), z); }
  return null;
}
// высадка десанта: на рубеже, при подрыве/тяжёлом уроне — к бою пешком
function campVehTick() {
  for (const v of VEH) {
    const C = v.campV; if (!C || !C.g || !v.alive || C.dropped) continue;
    const inV = v.pass.filter((u) => u.squad === C.g);
    if (!inV.length) { C.dropped = true; continue; }
    // попадание — десант сразу из машины
    if ((v.ai && v.ai.arr && Math.abs(v.sp) < 1.2 && B.t - (C.t0 || (C.t0 = B.t)) > 3) || v.hp < v.K.hp * 0.85) {
      C.dropped = true; let i = 0;
      for (const u of inV) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, i++); }
      const en = teamC(enemyTeam(v.team)), own = teamC(v.team), defT = !WALL() && !B.match && v.team === defTeam();
      // подкрепление обороны занимает рубеж рядом со своими, а не бежит в контратаку
      const tgt = defT && own ? own : en; C.g.phase = 'march'; C.g.route = tgt ? [[tgt.x, tgt.z]] : null; C.g.wi = 0;
      if (isFriend(v.team)) feed(C.g.name + ': десант спешился', 'me');
    }
  }
}
function brainDefend(team) {
  const foe = enemyTeam(team);
  const enemies = units.filter((u) => u.team === foe && u.alive);
  const eAlive = enemies.length + (PL.alive && PL.team === foe ? 1 : 0);
  const near = enemies.reduce((m, r) => Math.min(m, Math.hypot(r.pos.x, r.pos.z - HILL.cz)), 9999);
  const me = isFriend(team);
  if (team === 'h' && me) {
    if (B.contactT > 0 && B.t - B.contactT > 35 && !B.lullSaid) { B.lullSaid = true; cmdSay('Затишье. Перезарядиться, перевязать раненых, смотреть в оба'); }
    if (B.t - B.contactT < 5) B.lullSaid = false;
  }
  if (B.phaseD !== 'attack' && !(B.wd && B.wd[foe]) && eAlive > 0 && eAlive <= Math.max(1, Math.round(B.NA * 0.25)) && near > 120 && B.t > 60) {
    B.phaseD = 'attack';
    if (me) cmdSay('Добить оставшихся! Отделения — вперёд перебежками, кв. ' + grid(enemies[0] ? enemies[0].pos : PL.pos)); else feed('Противник контратакует!', 'bad');
  }
  const ks = [...TK[team].values()].filter((q) => B.t - q.t < 20 && Math.abs(q.pos.x) > 120 && Math.hypot(q.pos.x, q.pos.z - HILL.cz) < 650);
  for (const sq of squads) {
    if (sq.team !== team || sq.player || sq.static) continue;
    const al = sq.members.filter((m) => m.alive && !m.crawl && !m.nest && !m.mortar && !m.mortarU && m.state !== 'camp');
    if (sq.reserve && !sq.committed && ks.length >= 2) {
      const sd = Math.sign(ks.reduce((s, q) => s + q.pos.x, 0)) || 1; sq.committed = true;
      al.forEach((m, i) => { const s = slots.front.filter((q) => !q.used && Math.sign(q.pos.x) === sd && Math.abs(q.pos.x) > 70).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0]; if (s) { sendTo(m, s, i * 0.3); m.run = true; } });
      if (me) cmdSay(sq.name + ' (резерв) — на ' + (sd < 0 ? 'левый' : 'правый') + ' фланг! Противник обходит.');
    }
    if (!al.length || sq.bm) continue;
    if ((sq.order === 'village' || sq.order === 'rally' || sq.order === 'line') && B.phaseD !== 'attack') continue;
    if (sq.hunter || sq.cat) continue;   // ими управляет штаб
    const foc = al.map((m) => m.target).filter((x) => x && x.alive);
    sq.focus = foc.length ? foc[0] : null;
    const lost = 1 - sq.members.filter((m) => m.alive).length / sq.members.length;
    const front = al.filter((m) => !inRear(m));
    const danger = enemies.filter((r) => front.some((m) => m.pos.distanceTo(r.pos) < 45)).length;
    if (sq.order === 'hold' && front.length && (danger >= 2 || (lost >= 0.5 && near < 200))) {
      sq.order = 'fallback';
      al.forEach((m, i) => { const s = slots.rear.filter((q) => !q.used).sort((a, b) => Math.abs(a.pos.x - m.pos.x) - Math.abs(b.pos.x - m.pos.x))[0]; if (s) { sendTo(m, s, (i % 2) * 2); m.run = true; } });
      if (me) feed(sq.name + ': отходим во вторую траншею, прикрывайте!');
    }
    if (sq.order === 'fallback' && al.every((m) => m.state !== 'move')) sq.order = 'hold';
    if (B.phaseD === 'attack' && sq.order !== 'attack') { sq.order = 'attack'; sq.turn = 0; }
    if (sq.order === 'attack') {
      const moving = al.some((m) => m.state === 'move');
      if (!moving && enemies.length) {
        al.forEach((m, i) => { if (i % 2 !== sq.turn) m.coverT = B.t + 4; });
        al.filter((m, i) => i % 2 === sq.turn && m.cls !== 'medic').forEach((m, i) => {
          const tgt = enemies.reduce((a, r) => (r.pos.distanceTo(m.pos) < a.pos.distanceTo(m.pos) ? r : a), enemies[0]);
          if (m.pos.distanceTo(tgt.pos) < 60) return;
          const sp = spotNear(team, m.pos, tgt.pos, 20, 80, lerp(m.pos.x, tgt.pos.x, 0.4));
          if (sp) sendTo(m, sp, i * 0.4); else sendTo(m, null, i * 0.4, m.pos.clone().lerp(tgt.pos, 0.3));
        });
        sq.turn = 1 - sq.turn;
      }
    }
    al.forEach((m, i) => { m.sentry = i === 0; });
  }
}
function flareTick() {
  B.flareT -= 1.5;
  if (!isNight() || FL.on || B.flareT > 0) return;
  // светят обе стороны (в «Наступлении» — по очереди), над свежими засечками противника
  const teams = B.scen === 'match' ? ['h', 'r'] : ['h'], tm = teams[(B.flareN = (B.flareN || 0) + 1) % teams.length];
  if (!units.some((u) => u.team === tm && u.alive && !u.chute) || !TK[tm]) return;
  const ks = [...TK[tm].values()].filter((q) => B.t - q.t < 30);
  if (ks.length || (B.alarm && B.scen !== 'match')) { const at = ks.length ? pickR(ks).pos : new V3(gauss() * 200, 0, HILL.cz - rnd(450, 900)); launchFlare(at, tm); }
  B.flareT = rnd(26, 38);
}
function support() {
  // осветительные ракеты над известными противниками (люди, обе стороны сценария)
  flareTick();
  // если игрок за роботов или люди штурмуют — приданная батарея людей
  if (S.mortars !== false && (isFriend('r') || B.scen === 'att')) {
    B.hArtT = (B.hArtT || 50) - 1.5;
    if (B.hArtT <= 0) { const ks = [...TK.h.values()].filter((q) => B.t - q.t < 20 && !friendNear('h', q.pos, 60)); if (ks.length) { const tp = pickR(ks).pos; callArtillery(tp, 4, 18, 'h', 6, 2.0); if (isFriend('h')) cmdSay('Батарея: огонь по высоте, кв. ' + grid(tp) + '!'); else cmdSay('Люди вызвали артиллерию — в укрытие!'); } B.hArtT = rnd(45, 65); }
  }
}

/* ================= тройка игрока: команды ================= */
HOOK.squadMenu = function () { const p = $('sqPanel'); p.hidden = !p.hidden; };
document.querySelectorAll('#sqPanel button').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation();
  if (b.dataset.w) { B.who = b.dataset.w; document.querySelectorAll('#sqPanel [data-w]').forEach((x) => x.classList.toggle('on', x === b)); return; }
  squadCmd(b.dataset.c); $('sqPanel').hidden = true; }));
{ const bt = $('bTgt'); if (bt) bt.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); HOOK.designate(); }); }
{ const bs = $('bSurr'); if (bs) bs.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); HOOK.surrender(); }); }
HOOK.point = () => { if (B.active && PL.alive) orderTo('laser'); };
{ const bp = $('bPoint'); if (bp) bp.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (B.active && PL.alive) orderTo('laser'); }); }
function platoonCmd(c) {
  const me = B.side, att = me === attTeam();
  if (c === 'p_back' && B.fallback && B.fallTeam === me) { retreatTo(me, '', true); feed('Взвод уже отошёл в деревню — держим её', 'me'); return; }
  if (c === 'p_flankL' || c === 'p_flankR') {
    const s = c === 'p_flankL' ? 'flankL' : 'flankR', att = WALL() || me === attTeam();
    const list = squads.filter((q) => q.team === me && !q.player && !q.static && q.members.some((m) => m.alive));
    const txt2 = 'Взвод: ' + (att ? 'обход ' : 'усилить ') + (s === 'flankL' ? 'левого' : 'правого') + ' фланга!';
    feed('Вы: ' + txt2, 'me');
    if (att) list.slice(0, Math.max(1, Math.ceil(list.length / 2))).forEach((q) => { q.tactic = s; if (q.phase !== 'assault') q.phase = 'bound'; });
    else { const q = list.find((x) => x.reserve && !x.committed) || list[list.length - 1]; if (q) { q.committed = true; const sd = s === 'flankL' ? -1 : 1; q.members.filter((m) => m.alive).forEach((m, i) => { const sl = slots.front.filter((z) => !z.used && Math.sign(z.pos.x) === sd && Math.abs(z.pos.x) > 70).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0]; if (sl) { sendTo(m, sl, i * 0.3); m.run = true; } }); } }
    return;
  }
  const txt = { p_adv: att ? 'Взвод, слушай мою команду! Все — на штурм, вперёд!' : 'Взвод, контратака! Отделения — вперёд перебежками!', p_hold: 'Взвод, держать рубеж! Без команды не отходить!', p_back: att ? 'Взвод, отходим на перегруппировку!' : 'Взвод, отход во вторую траншею!' }[c];
  feed('Вы: ' + txt, 'me'); vSay(txt, null, { force: true, rate: 1.2, pitch: 0.8 });
  for (const sq of squads) {
    if (sq.team !== me || sq.player || sq.static) continue;
    const al = sq.members.filter((m) => m.alive && !m.nest && !m.mortar && m.state !== 'camp');
    al.forEach((m) => { m.orderT = 0; });
    if (sq.order === 'village' && c !== 'p_back') sq.order = 'hold';
    if (att) {
      if (c === 'p_adv') sq.phase = 'assault';
      else if (c === 'p_hold') { sq.phase = 'hold'; sq.holdT = B.t + 45; al.forEach((m) => { if (m.state === 'move') { m.state = 'pos'; m.dest = null; } }); }
      else { sq.phase = 'regroup'; sq.regroupT = B.t + 35; const cc = groupCenter(sq); if (cc) { const back = new V3(cc.x, 0, cc.z - 160); al.forEach((m, i) => { const sp = spotNear(me, m.pos, back, 40, 220, m.pos.x); if (sp) sendTo(m, sp, i * 0.3); else sendTo(m, null, i * 0.3, m.pos.clone().add(_v.set(0, 0, -120))); m.run = true; }); } }
    } else {
      if (c === 'p_adv') { sq.order = 'attack'; sq.turn = 0; }
      else if (c === 'p_hold') { sq.order = 'hold'; al.forEach((m) => { if (m.state === 'move' && !m.home) { m.state = 'pos'; m.dest = null; } }); }
      else { sq.order = 'fallback'; al.forEach((m, i) => { const s = slots.rear.filter((q) => !q.used).sort((a, b) => Math.abs(a.pos.x - m.pos.x) - Math.abs(b.pos.x - m.pos.x))[0]; if (s) { sendTo(m, s, (i % 2) * 1.5); m.run = true; } }); }
    }
  }
  if (!att) B.phaseD = c === 'p_adv' ? 'attack' : 'hold';
}
function squadCmd(c) {
  if (c === 'p_vil') { if (B.active && PL.alive) { if (WALL()) feed('Отход в деревню — только в обороне высоты'); else retreatTo(B.side, 'Приказ капитана', true); } return; }
  if (c === 'tgt') { HOOK.designate(); return; }
  if (c && c.startsWith('go_')) { if (B.active && PL.alive) orderTo(c.slice(3)); return; }
  if (c && c.startsWith('p_')) { if (B.active && PL.alive) platoonCmd(c); return; }
  const sq = PL.squad; if (!sq || !B.active) return;
  const al = sq.members.filter((m) => m.alive);
  al.forEach((m) => { m.orderT = 0; });
  if (!al.length) { feed('В тройке никого не осталось', 'bad'); return; }
  sq.order = c; sq.orderT = B.t + 25; if (VO()) VO().order(c);
  if (c === 'fire') {
    if (!LRF.pt || LRF.t <= 0) { feed('Наведите бинокль и измерьте дальность — это точка огня'); sq.order = 'hold'; return; }
    sq.firePt = LRF.pt.clone(); feed('Тройка: принял, огонь по точке ' + Math.round(LRF.pt.distanceTo(PL.pos)) + ' м', 'me');
  } else if (c === 'follow') feed('Тройка: за тобой!', 'me');
  else if (c === 'hold') { al.forEach((m) => { if (m.state === 'move') { m.state = 'pos'; m.dest = null; } }); feed('Тройка: держим позицию', 'me'); }
  else if (c === 'cover') feed('Тройка: прикрываем, подавляем!', 'me');
  else if (c === 'advance') {
    const toward = LRF.pt && LRF.t > 0 ? LRF.pt.clone() : PL.pos.clone().add(_v.set(-Math.sin(P.yaw) * 100, 0, -Math.cos(P.yaw) * 100));
    al.forEach((m, i) => { const sp = spotNear(sq.team, m.pos, toward, 15, 70, lerp(m.pos.x, toward.x, 0.3)); if (sp) sendTo(m, sp, (i % 2) * 2.5); else sendTo(m, null, (i % 2) * 2.5, m.pos.clone().lerp(toward, 0.3)); });
    feed('Тройка: вперёд перебежками, по двое!', 'me'); sq.order = 'hold';
  } else if (c === 'back') {
    al.forEach((m, i) => { const s = B.scen === 'def' ? slots.rear.filter((q) => !q.used).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos))[0] : null; if (s) sendTo(m, s, i * 0.6); else sendTo(m, null, i * 0.6, m.pos.clone().add(_v.set(0, 0, B.scen === 'def' ? 60 : -60))); });
    feed('Тройка: отходим!', 'me'); sq.order = 'hold';
  }
}
// аптечка: перевязка занимает время (оружие опущено), результат — в конце
HOOK.medkit = function () {
  if (!B.active || !PL.alive || PL.robot) return;
  if (!PL.downed && worstBleed()) {
    const nearDn = units.some((u) => u.team === PL.team && u.pos.distanceTo(PL.pos) < 3.2 && !u.alive && u.down && !u.dead && !u.evac);
    if (!nearDn) { if (SS.startAction) { if (!SS.startAction('bandage', 2.2, () => { if (PL.alive && !PL.downed) bandageNow(); }, 0.92)) feed('Сначала закончите перезарядку / действие', 'me'); } else bandageNow(); return; }
  }
  if (PL.kit > 0 && !PL.downed) {
    const near = units.some((u) => u.team === PL.team && u.pos.distanceTo(PL.pos) < 3.2 && ((!u.alive && u.down && !u.dead && !u.evac) || (u.alive && u.hp < 90)));
    if (near || PL.hp < 100 || PL.bleed > 0) { if (SS.startAction) { if (!SS.startAction('bandage', near ? 3.2 : 2.6, () => { if (PL.alive && !PL.downed) medkitNow(); }, 0.92)) feed('Сначала закончите перезарядку / действие', 'me'); return; } }
  }
  medkitNow();
};
function medkitNow() {
  if (!B.active || !PL.alive || PL.robot) return;
  const medic = ADVM() ? B.match.role === 'medic' : S.role === 'medic';
  if (PL.kit > 0 && !PL.downed) {
    const dn = units.filter((u) => u.team === PL.team && !u.alive && u.down && !u.stab && !u.dead && !u.evac && u.pos.distanceTo(PL.pos) < 3.2)[0];
    if (dn && canRevive(dn)) { PL.kit--; reviveUnit(dn, medic ? 25 : 10, PL); B.healed++; updateMedBtn(); if (ADVM()) { B.match.revs++; B.match.pRec.sc += 80; xpGain(80, 'Спасение раненого'); } return; }
    if (dn && medic) { PL.kit--; dn.stab = true; B.healed++; feed('Вы остановили кровотечение (' + clsName(dn.cls) + '). Тащите его в медпункт — метка +', 'me'); updateMedBtn(); return; }
    const w = units.filter((u) => u.team === PL.team && u.alive && u.hp < 90 && u.pos.distanceTo(PL.pos) < 3.2).sort((a, b) => a.hp - b.hp)[0];
    if (w) { const a = medic ? 25 : 10; PL.kit--; w.hp = Math.min(100, w.hp + a); B.healed++; feed('Вы перевязали бойца (' + clsName(w.cls) + '): +' + a, 'me'); updateMedBtn(); return; }
  }
  if (worstBleed() && bandageNow()) { /* перевязка */ }
  else if (PL.kit > 0 && PL.hp < 100) { PL.kit--; PL.hp = Math.min(100, PL.hp + 25); if (PL.W) for (const k of WP) PL.W[k].s *= 0.8; woundFx(); feed('Аптечка: обезболивающее и перевязка, +25', 'me'); bleedUI(); }
  else if (PL.hp < 100) { PL.calledMedic = false; PL.hp = Math.min(PL.hp, 69); feed('Санитара! — зовёте помощь'); }
  else if (medic) feed('Рядом нет раненых — подойдите вплотную (3 м)');
  updateMedBtn();
};
function updateMedBtn() { const e = $('medTxt'); if (!e) return; const wb = PL.alive && !PL.robot ? worstBleed() : null; e.textContent = wb ? 'ПЕРЕВЯЗКА ' + (PL.band || 0) : 'АПТЕЧКА ' + PL.kit; }
// санитар/медпункт: всё перевязано, тяжесть снижается
function medicTreat() { if (PL.W) for (const k of WP) { const w = PL.W[k]; if (w.b > 0 || w.s >= 4) w.band = true; w.b = 0; w.s *= 0.45; } PL.band = Math.max(PL.band || 0, 4); woundSum(); woundFx(); bleedUI(); }
// перевязка своей раны: самое опасное кровотечение; бинты кончились — вскрываем аптечку (+3 бинта)
function bandageNow() {
  const wb = worstBleed(); if (!wb) return false;
  if (!(PL.band > 0)) { if (PL.kit > 0) { PL.kit--; PL.band = 3; } else { feed('Нечем перевязать — зовите санитара!', 'bad'); return true; } }
  PL.band--; const w = PL.W[wb]; w.b = 0; w.band = true; PL.hp = Math.min(100, PL.hp + 4); woundSum(); woundFx();
  const nx = worstBleed(); feed('Перевязали: ' + WN[wb] + (nx ? '. Ещё кровит: ' + WN[nx] : '. Кровотечение остановлено') + ' (бинтов ' + PL.band + ')', 'me');
  bleedUI(); return true;
}
// станковый пулемёт: сесть / слезть
function nearNest() { if (!B.active || !PL.alive) return null; for (const n of nests) if (Math.hypot(n.pos.x - P.x, n.pos.z - P.z) < 3.2 && !n.crew.some((c) => c.alive && c.team !== PL.team)) return n; return null; }
function mount(n) {
  B.mounted = n; B.prevW = S.rifle;
  if (!n.wp) n.wp = W_('kord');
  SS.selectRifle(WIDX('kord'));
  const back = _v.set(Math.sin(n.yaw), 0, Math.cos(n.yaw));
  P.x = n.pos.x + back.x * 0.9; P.z = n.pos.z + back.z * 0.9; P.stance = 0; P.yaw = n.yaw; P.pitch = 0;
  n.piv.visible = false;
  feed('Вы за «Кордом». Длинными очередями — по роботам', 'me');
}
function dismount() {
  const n = B.mounted; if (!n) return;
  n.piv.visible = true; B.mounted = null;
  SS.selectRifle(B.prevW != null ? B.prevW : B.loadout[0]);
}
HOOK.use = function () { if (!B.active || !PL.alive || DRN.on) return; if (B.veh) { vehExitReq(); return; } if (nearArmory() && !B.drag && !B.mounted && !B.mortarMode) { useArmory(); return; } if (B.drag) { B.drag = null; HOOK.speedMul = 1; feed('Вы оставили раненого'); return; } if (B.mounted) { dismount(); return; } if (B.mortarMode) { dismountMortar(); return; } const n = nearNest(); if (n) { mount(n); return; } const m = nearMortar(); if (m) { mountMortar(m); return; } const dw = nearDowned(); if (dw) { B.drag = dw; HOOK.speedMul = 0.42; feed('Тащите раненого (' + clsName(dw.cls) + ') в медпункт — белая метка с крестом. Отпустить: «БРОСИТЬ»', 'me'); return; } const dp = nearDrop(); if (dp) { pickDrop(dp); return; } const nv = nearVeh(); if (nv) { vehEnter(nv); return; } if (nearCrate()) resupply(); };
const _use0 = HOOK.use;
HOOK.use = function () { const pw = !B.veh && !B.drag ? nearPOW() : null; if (pw) { capturePOW(pw); return; } const oa = opAct(); if (oa) { oa.go(); return; } return _use0 ? _use0() : undefined; };
HOOK.move = function () {
  if (!B.active) return;
  if (B.mounted) { const n = B.mounted; const back = _v.set(Math.sin(n.yaw), 0, Math.cos(n.yaw)); P.x = n.pos.x + back.x * 0.9; P.z = n.pos.z + back.z * 0.9; P.yaw = n.yaw + clamp(angDiff(P.yaw, n.yaw), -1.2, 1.2); }
  if (B.mortarMode) { const m = B.mortarMode; P.x = m.pos.x; P.z = m.pos.z + 1.2; }
  if (!B.mounted && !B.mortarMode) solidPush();
  if (B.match && PL.alive) { const r = B.match.A.rect; P.x = clamp(P.x, r[0] + 1, r[2] - 1); P.z = clamp(P.z, r[1] + 1, r[3] - 1);
    if (ADVM()) { const eb = B.wm[enemyTeam(B.side)], dx = P.x - eb[0], dz = P.z - eb[1], d = Math.hypot(dx, dz); if (d < 60 && d > 0.01) { P.x = eb[0] + dx / d * 60; P.z = eb[1] + dz / d * 60; } } }
};
/* ================= мины и растяжки ================= */
// сапёр в каждом отделении ставит растяжки (ОЗМ на колышке), нажимные ПМН и ТМ-62 против техники на подступах к своим позициям;
// чужие мины замечает и снимает. Сторона, заметившая мину, её обходит; не заметившая — подрывается.
const MINES = [];
const mineMat = new THREE.MeshLambertMaterial({ color: 0x4a4a3a }), wireMat = new THREE.LineBasicMaterial({ color: 0x9a9a88, transparent: true, opacity: 0.55 });
const mineGeoA = new THREE.CylinderGeometry(0.055, 0.055, 0.05, 8), mineGeoT = new THREE.CylinderGeometry(0.16, 0.16, 0.09, 10), stakeGeo = new THREE.BoxGeometry(0.03, 0.4, 0.03);
function mineAdd(kind, pos, team, owner, yaw) {
  const g = new THREE.Group(), y = terrainH(pos.x, pos.z), m = { kind, pos: new V3(pos.x, y, pos.z), team, owner: owner || null, seen: { h: false, r: false }, g, t: B.t, a: null, b: null };
  m.seen[team] = true;
  if (kind === 'trip') {
    const ux = Math.cos(yaw || 0), uz = -Math.sin(yaw || 0), L = 1.6;
    m.a = new V3(pos.x - ux * L, 0, pos.z - uz * L); m.b = new V3(pos.x + ux * L, 0, pos.z + uz * L); m.a.y = terrainH(m.a.x, m.a.z); m.b.y = terrainH(m.b.x, m.b.z);
    for (const q of [m.a, m.b]) { const st = new THREE.Mesh(stakeGeo, mineMat); st.position.set(q.x, q.y + 0.2, q.z); g.add(st); }
    const body = new THREE.Mesh(mineGeoA, mineMat); body.scale.set(1.3, 2.6, 1.3); body.position.set(m.a.x, m.a.y + 0.18, m.a.z); g.add(body);
    const lg = new THREE.BufferGeometry().setFromPoints([new V3(m.a.x, m.a.y + 0.14, m.a.z), new V3(m.b.x, m.b.y + 0.14, m.b.z)]); g.add(new THREE.Line(lg, wireMat));
  } else { const b = new THREE.Mesh(kind === 'at' ? mineGeoT : mineGeoA, mineMat); b.position.set(pos.x, y + 0.01, pos.z); g.add(b); }
  scene.add(g); MINES.push(m); return m;
}
function mineDel(m) { scene.remove(m.g); const i = MINES.indexOf(m); if (i >= 0) MINES.splice(i, 1); }
function mineClear() { for (const m of MINES.slice()) mineDel(m); }
const segD = (p, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, 0, 1); return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t); };
function mineBoom(m, who) {
  mineDel(m);
  const by = m.owner && m.owner.isPlayer ? 'player' : '', owner = m.owner && m.owner.isPlayer ? PL : m.owner;
  if (m.kind === 'at') { explode(m.pos.clone().setY(m.pos.y + 0.3), 2.4, { by, owner, veh: who && who.K ? who : null, weap: 'mine' }); }
  else explode((m.kind === 'trip' ? m.a : m.pos).clone().setY((m.kind === 'trip' ? m.a.y : m.pos.y) + (m.kind === 'trip' ? 0.9 : 0.1)), m.kind === 'trip' ? 0.85 : 0.6, { by, owner, weap: 'mine' });
  if (who && !who.K && isFriend(who.team || PL.team)) feed(who.isPlayer ? 'Вы подорвались на ' + (m.kind === 'trip' ? 'растяжке!' : 'мине!') : clsName(who.cls) + ' подорвался на ' + (m.kind === 'trip' ? 'растяжке' : 'мине'), 'bad');
  if (who && who.K && isFriend(who.team)) feed(who.K.name + ' подорвался на противотанковой мине!', 'bad');
}
function minesTick(dt) {
  if (!MINES.length && !B.sapOn) return;
  if ((B.mineT = (B.mineT || 0) - dt) > 0) return; B.mineT = 0.1;
  for (const m of MINES.slice()) {
    const R = m.kind === 'trip' ? 2.2 : m.kind === 'at' ? 2.4 : 0.8;
    // техника: только противотанковые (и растяжки рвёт, но без вреда броне)
    for (const v of VEH) {
      if (!v.alive || flying(v) || v.team === m.team || m.seen[v.team] || Math.abs(v.pos.x - m.pos.x) > 4 || Math.abs(v.pos.z - m.pos.z) > 4) continue;
      if (m.kind === 'at' ? Math.hypot(v.pos.x - m.pos.x, v.pos.z - m.pos.z) < 2.2 : (m.kind === 'trip' ? segD(v.pos, m.a, m.b) < 1.6 : Math.hypot(v.pos.x - m.pos.x, v.pos.z - m.pos.z) < 1.6)) { mineBoom(m, v); break; }
    }
    if (!MINES.includes(m) || m.kind === 'at') continue;
    for (const u of units) {
      if (!u.alive || u.veh || u.team === m.team || isBot(u) || Math.abs(u.pos.x - m.pos.x) > R + 1 || Math.abs(u.pos.z - m.pos.z) > R + 1) continue;
      const d = m.kind === 'trip' ? segD(u.pos, m.a, m.b) : Math.hypot(u.pos.x - m.pos.x, u.pos.z - m.pos.z);
      if (m.seen[u.team]) continue;
      // кто идёт осторожно (не бегом) иногда замечает проволоку/мину в паре метров
      if (d < 3 && Math.random() < (u.sap ? 0.3 : u.run ? 0.006 : 0.025)) { m.seen[u.team] = true; if (isFriend(u.team) && (u.squad === PL.squad || Math.random() < 0.5)) feed(clsName(u.cls) + ': ' + (m.kind === 'trip' ? 'растяжка!' : 'мина!') + ' Обходим', 'me'); continue; }
      if (d < (m.kind === 'trip' ? 0.3 : 0.45)) { mineBoom(m, u); break; }
    }
    if (!MINES.includes(m) || m.kind === 'at') continue;
    // игрок
    if (PL.alive && !PL.downed && !B.veh && PL.team !== m.team && !m.seen[PL.team]) {
      const d = m.kind === 'trip' ? segD(PL.pos, m.a, m.b) : Math.hypot(PL.pos.x - m.pos.x, PL.pos.z - m.pos.z);
      if (d < 4 && (P.stance > 0 || !P.sprint) && Math.random() < (P.stance > 0 ? 0.12 : 0.03)) { m.seen[PL.team] = true; feed('Вы заметили ' + (m.kind === 'trip' ? 'растяжку' : 'мину') + ' — обойдите или снимите (кнопка «Мина» рядом)', 'me'); }
      else if (d < (m.kind === 'trip' ? 0.3 : 0.45)) mineBoom(m, PL);
    }
  }
  // сапёры снимают замеченные чужие мины
  for (const u of units) {
    if (!u.alive || !u.sap || u.veh || u.target) continue;
    const m = MINES.find((q) => q.team !== u.team && q.seen[u.team] && Math.abs(q.pos.x - u.pos.x) < 12 && Math.abs(q.pos.z - u.pos.z) < 12);
    if (!m) continue;
    if (Math.hypot(m.pos.x - u.pos.x, m.pos.z - u.pos.z) < 1.8) { u.defT = (u.defT || 0) + 0.1; u.crouchT = 1; if (u.defT > 4) { u.defT = 0; mineDel(m); if (isFriend(u.team)) feed('Сапёр: ' + (m.kind === 'trip' ? 'растяжку' : 'мину') + ' снял', 'me'); } }
    else if (u.state !== 'move' && !threatNear(u, 60)) sendTo(u, null, 0, m.pos, true);
  }
}
// сапёры ставят мины на подступах к своим позициям (раз в 1,5 с, вместе с «мозгом» сторон)
function sapperTick() {
  B.sapOn = true;
  for (const g of squads) {
    if (g.player || !g.members.some((m) => m.alive)) continue;
    if (!g.members.some((m) => m.alive && m.sap != null)) { const c = g.members.find((m) => m.alive && m.cls === 'rifle' && !m.veh) || g.members.find((m) => m.alive && (m.cls === 'scout' || m.cls === 'rpg') && !m.veh); if (c) c.sap = 3; }
  }
  if (MINES.length > 40) return;
  for (const u of units) {
    if (!u.alive || !(u.sap > 0) || u.veh || u.target || u.carry || u.nest || u.mortar || u.chute) continue;
    if (u.sapGo) {
      if (B.t - u.sapGo.t > 50 || threatNear(u, 90)) { u.sapGo = null; continue; }
      if (Math.hypot(u.sapGo.pos.x - u.pos.x, u.sapGo.pos.z - u.pos.z) < 2) {
        u.plT = (u.plT || 0) + 1.5; u.crouchT = 1;
        if (u.plT >= 3) { u.plT = 0; mineAdd(u.sapGo.kind, u.sapGo.pos, u.team, u, u.sapGo.yaw); u.sap--; if (isFriend(u.team) && Math.random() < 0.5) feed('Сапёр: ' + (u.sapGo.kind === 'trip' ? 'растяжку поставил' : u.sapGo.kind === 'at' ? 'ТМ-62 на дороге установил' : 'ПМН установил') + ', кв. ' + grid(u.sapGo.pos), 'me'); u.sapGo = null; }
      } else if (u.state !== 'move') sendTo(u, null, 0, u.sapGo.pos, true);
      continue;
    }
    if (Math.random() > 0.08 || [...TK[u.team].values()].some((q) => B.t - q.t < 12 && q.pos.distanceTo(u.pos) < 150)) continue;
    // откуда ждём противника
    let c = null, eb = null;
    if (ADVM() && B.pts) { const own = B.pts.filter((q) => q.own === u.team && q.pos.distanceTo(u.pos) < 180); if (!own.length) continue; c = pickR(own).pos; const b = B.wm[u.team === 'h' ? 'r' : 'h']; eb = new V3(b[0], 0, b[1]); }
    else if (!B.match && u.team === defTeam()) { c = new V3(u.pos.x, 0, HILL.cz - 60); eb = new V3(u.pos.x, 0, HILL.cz - 900); }
    else continue;
    const dx = eb.x - c.x, dz = eb.z - c.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, R0 = rnd(28, 55), lat = gauss() * 18;
    const pos = new V3(c.x + fx * R0 - fz * lat, 0, c.z + fz * R0 + fx * lat); if (B.match) clampArena(pos, 4); pos.y = terrainH(pos.x, pos.z);
    if (MINES.some((q) => q.pos.distanceTo(pos) < 8) || pos.y < -0.8) continue;
    const kind = u.sap === 1 && ADVM() ? 'at' : Math.random() < 0.6 ? 'trip' : 'ap';
    u.sapGo = { pos, kind, yaw: Math.atan2(fx, fz) + Math.PI / 2, t: B.t }; u.orderT = B.t + 40;
  }
}
// игрок: «Мина» — снять замеченную рядом или поставить растяжку перед собой (2 на жизнь)
HOOK.mineBtn = function () {
  if (!B.active || !PL.alive || PL.downed || B.veh) return false;
  const m = MINES.find((q) => q.team !== PL.team && q.seen[PL.team] && Math.hypot(q.pos.x - PL.pos.x, q.pos.z - PL.pos.z) < 2.5);
  if (m) { mineDel(m); feed('Вы сняли ' + (m.kind === 'trip' ? 'растяжку' : 'мину'), 'me'); SS.sfx('click', 0.8); return true; }
  if (B.op && PL.atm > 0) { opMine(); return true; }
  if (PL.mines == null) PL.mines = 2;
  if (PL.mines <= 0) { feed('Растяжек больше нет (2 на бой)', 'bad'); return true; }
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), pos = new V3(P.x + fx * 2.2, 0, P.z + fz * 2.2);
  mineAdd('trip', pos, PL.team, PL, P.yaw); PL.mines--; feed('Растяжка установлена (' + PL.mines + ' осталось). Свои о ней знают', 'me'); SS.sfx('magIn', 0.4); return true;
};
// разрыв 30-мм осколочно-фугасного снаряда
HOOK.heBurst = function (pt, b) {
  if (!B.active) return;
  const g30 = b.rf.id === 'gsh30'; let veh = null;
  if (g30) { let bd = 0.6; for (const v of VEH) if (v.alive && Math.abs(v.pos.x - pt.x) < 14 && Math.abs(v.pos.z - pt.z) < 14) { const q = boxDist(v, pt); if (q < bd) { bd = q; veh = v; } } }
  explode(pt, g30 ? 1 : b.rf.id === 'upk23' ? 0.24 : 0.34, { by: b.player ? 'player' : '', owner: b.owner || (b.player ? PL : null), weap: g30 ? 'gsh30' : '2a42', veh, lite: true, ground: pt.y - terrainH(pt.x, pt.z) < 0.6 });
};
HOOK.dayNight = function (night) {
  if (!B.active || B.over) return;
  feed(night ? 'Стемнело. Ночь — включайте ПНВ, ждите осветительных ракет' : 'Светает. Видимость восстанавливается', 'me');
  if (night && SS.VIS.mode === 'off' && PL.robot) SS.setVision('thermal'); else if (night && isDark() && SS.VIS.mode === 'off' && PL.alive) SS.setVision('nvg');
  if (!night && SS.VIS.mode === 'nvg') SS.setVision('off');
  if (night) B.flareT = Math.min(B.flareT || 0, rnd(4, 10));
};
HOOK.fired = function (silent) { PL.firedT = silent ? B.t - 2.1 : B.t; if (B.op) opShot(silent); if (!silent && isNight() && B.active) flashLight(camera.position, 1.3); };
// помощник: если прицел почти на известном враге — сам добавляет возвышение на падение пули
HOOK.autoElev = function (dir, rf) {
  if (!B.active || !(S.assist || PL.robot) || rf.type === 'rocket' || rf.type === 'mortar') return 0;
  let best = null, ba = 0.035;
  for (const [e, k] of TK[PL.team]) {
    if (!e.alive || e.isPlayer || B.t - k.t > 6) continue;
    const tp = aimPointOf(e, 'torso', _v2);
    const d = _v3.copy(tp).sub(camera.position); const D = d.length(); if (D < 30 || D > 1500) continue;
    d.divideScalar(D);
    const a = Math.acos(clamp(d.dot(dir), -1, 1));
    if (a < ba) { ba = a; best = { D, ty: d.y }; }
  }
  if (!best) return 0;
  const need = SS.stdElev(rf, best.D) - SS.elevRad();
  const above = Math.asin(clamp(dir.y, -1, 1)) - Math.asin(clamp(best.ty, -1, 1));
  return clamp(need - above, -0.03, 0.06);
};

/* ================= анимация ================= */
function poseHuman(u, dt) {
  const r = u.rig, T = u.T;
  if (!u.pv) u.pv = initPV(PV_H, { hipsY: 0.95 });
  if (u.down) {
    const D = DOWN_H[u.pose];
    for (const k of PV_H) T[k] = D[k];
    if (u.writhe) { const w = SS.getSimT() + u.id; T.shLx += Math.sin(w * 1.3) * 0.25; T.faL += Math.sin(w * 1.7) * 0.3; T.headX += Math.sin(w * 0.9) * 0.15; T.thL += Math.sin(w * 0.6) * 0.12; }
    blendPV(u, PV_H, dt * 3);
  } else {
    u.crouch = lerp(u.crouch, u.crouchT, Math.min(1, dt * 6));
    const c = u.crouch, run = Math.min(1, u.mv), sprint = u.run && run > 0.6 ? 1 : 0, limp = u.hp < 50 ? 1 : 0;
    u.flinch = (u.flinch || 0) * Math.exp(-dt * 7);
    u.ph += dt * (2.6 + run * 7);
    const sw = Math.sin(u.ph) * run;
    T.hipsY = lerp(0.95, 0.42, c) - run * 0.06 + Math.abs(Math.sin(u.ph)) * 0.05 * run;
    T.thL = 1.25 * c + sw * 0.8 + run * 0.15; T.thR = 1.25 * c - sw * 0.8 + run * 0.15;
    T.snL = -2.1 * c - Math.max(0, Math.sin(u.ph + 1.6)) * 1.3 * run - run * 0.2;
    T.snR = -2.1 * c - Math.max(0, Math.sin(u.ph + 1.6 + Math.PI)) * 1.3 * run - run * 0.2;
    u.kick *= Math.exp(-dt * 12);
    T.torX = -0.5 * c - 0.3 * run + (1 - run) * u.pitch * 0.5 + u.kick * 0.08;
    T.torY = Math.sin(u.ph) * 0.12 * run + u.head * 0.25; T.headX = u.pitch * 0.3 * (1 - run) + run * 0.25; T.headY = u.head * 0.75;
    T.torX -= sprint * 0.28; T.torX += u.flinch * 0.42; T.torY += u.flinch * 0.38 * (u.flinchS || 1); T.headX += u.flinch * 0.3;
    if (limp && run > 0.1) { T.thR *= 0.5; T.snR *= 0.55; T.hipsY -= Math.max(0, Math.sin(u.ph)) * 0.06; T.torY += Math.sin(u.ph) * 0.08; }
    if (u.cls === 'rpg') { T.shRx = 2.4; T.shRz = 0.2; T.faR = 1.2; T.shLx = 1.3; T.shLz = -0.3; T.faL = 0.4; T.gunX = u.pitch * 0.4; }
    else if (run > 0.3) { T.shRx = 0.9; T.shRz = 0; T.faR = 1.1; T.shLx = 1.1; T.shLz = -0.4; T.faL = 0.9; T.gunX = 0.7; }
    else { T.shRx = 1.3 + u.pitch * 0.5; T.shRz = 0; T.faR = 0.35; T.shLx = 1.45 + u.pitch * 0.5; T.shLz = -0.35; T.faL = 0.2; T.gunX = u.pitch * 0.5 - c * 0.6 + u.kick * 0.05; }
    T.shRx += u.kick * 0.18;
    if (u.reloadT > 0) { const rp = Math.sin(B.t * 3.4 + u.id); T.shLx = 0.5 + rp * 0.35; T.shLz = -0.15; T.faL = 1.55 + rp * 0.3; T.gunX -= 0.55; T.headX += 0.35; T.torY += 0.15; }
    else if (u.hp < 45 && run < 0.2 && !u.target) { T.shLx = 0.45; T.shLz = 0.35; T.faL = 1.9; T.torX -= 0.15; }
    if (u.healing) { T.hipsY = 0.5; T.thL = 1.5; T.snL = -1.6; T.thR = 0.2; T.snR = -1.7; T.torX = -0.7; T.shLx = 1.1; T.shRx = 1.0; T.faL = 0.6 + Math.sin(B.t * 6) * 0.3; T.faR = 0.8; T.gunX = -0.9; }
    if (u.chute) { T.hipsY = 0.95; T.thL = 0.15; T.thR = 0.05; T.snL = -0.35; T.snR = -0.2; T.torX = 0; T.shLx = 2.9; T.shLz = -0.35; T.shRx = 2.9; T.shRz = 0.35; T.faL = 0.4; T.faR = 0.4; T.gunX = -1.3; T.headX = 0.3; }
    if (u.mortar) { T.shLx = 0.9 + u.kick * 0.8; T.shRx = 0.9 + u.kick * 0.8; T.faL = 0.8; T.faR = 0.8; T.gunX = -0.9; }
    if (u.proneK > 0.05) { const k = u.proneK; T.hipsY = lerp(T.hipsY, 0.95, k); T.thL *= 1 - k; T.thR = lerp(T.thR, 0.12, k); T.snL = lerp(T.snL, -0.15, k); T.snR = lerp(T.snR, -0.5, k); T.torX *= 1 - k; T.torY *= 1 - k; T.headX = lerp(T.headX, 1.3, k); }
    u.hold = u.chute || u.mortar || u.healing ? null : u.carry ? 'low' : u.reloadT > 0 ? 'reload' : run > 0.3 ? 'low' : 'aim';
    if (u.hold === 'aim') { const bl = u.cls === 'rpg' ? 0.3 : 0.5; T.torY -= bl; T.headY += bl * 0.9; }   // корпус развёрнут, голова — на цель
    else if (u.hold === 'low') { T.torY -= 0.2; T.headY += 0.2; }
    blendPV(u, PV_H, dt * 11);
  }
  const v = u.pv;
  r.hips.position.y = v.hipsY;
  r.thL.rotation.set(v.thL, 0, 0); r.thR.rotation.set(v.thR, 0, 0);
  r.snL.rotation.set(v.snL, 0, 0); r.snR.rotation.set(v.snR, 0, 0);
  r.torso.rotation.set(v.torX, v.torY, 0); r.head.rotation.set(v.headX, v.headY, 0);
  r.shL.rotation.set(v.shLx, 0, v.shLz); r.shR.rotation.set(v.shRx, 0, v.shRz);
  r.faL.rotation.set(v.faL, 0, 0); r.faR.rotation.set(v.faR, 0, 0);
  if (u.fall) updateFall(u, dt);
  u.proneK = lerp(u.proneK || 0, u.prone && u.alive && !u.down ? 1 : 0, Math.min(1, dt * 3.5));
  r.root.rotation.set(0, u.yaw, 0); r.root.position.copy(u.pos);
  if (u.fall) r.tilt.quaternion.setFromAxisAngle(u.fall.ax, u.fall.th); else if (u.proneK > 0.02) { r.tilt.quaternion.setFromAxisAngle(_v.set(1, 0, 0), -1.45 * u.proneK); r.root.position.y += 0.14 * u.proneK; } else r.tilt.quaternion.identity();
  if (!u.down && !u.fall && u.hold) { if (!u.gq || AIM.mode !== 'hip' || Math.abs(u.pos.x - camera.position.x) + Math.abs(u.pos.z - camera.position.z) < 200 || ((u.id + B.rf) & 3) === 0) holdGun(u, false, u.hold, dt * (u.gq && Math.abs(u.pos.x - camera.position.x) + Math.abs(u.pos.z - camera.position.z) >= 200 ? 4 : 1)); }
  else { const p0 = r.gun.userData.p0; u.gq = null; r.gun.position.copy(p0); r.gun.rotation.set(v.gunX, 0, 0); }
}
const PV_R = ['hipsY', 'thL', 'thR', 'snL', 'snR', 'torX', 'torY', 'torZ', 'headX', 'headY', 'shLx', 'shLz', 'shRx', 'shRz', 'faL', 'faR'];
function poseRobot(u, dt) {
  const r = u.rig, T = u.T;
  if (!u.pv) u.pv = initPV(PV_R, { hipsY: 1.2 });
  if (u.alive) u.crouch = lerp(u.crouch, u.crouchT || 0, Math.min(1, dt * 4));
  const m = Math.min(1.6, u.mv), c = u.crouch, runK = clamp((m - 1) / 0.6, 0, 1);
  if (u.alive && !u.crawl) u.ph += dt * TAU * (0.9 + m * 0.75);
  const sw = Math.sin(u.ph) * (0.5 + 0.25 * runK) * Math.min(1, m);
  const limpL = u.Z.thighL.int < 0.4 ? 0.5 : 1, limpR = u.Z.thighR.int < 0.4 ? 0.5 : 1;
  u.kick *= Math.exp(-dt * 12);
  T.hipsY = 1.2 - Math.abs(Math.cos(u.ph)) * (0.06 + 0.06 * runK) * Math.min(1, m) - c * 0.5;
  T.thL = sw * limpL + c * 1.25 + runK * 0.15; T.thR = -sw * limpR + c * 1.25 + runK * 0.15;
  T.snL = -Math.max(0, Math.sin(u.ph + 1.3)) * (0.8 + runK * 0.6) * Math.min(1, m) - c * 1.7; T.snR = -Math.max(0, Math.sin(u.ph + 1.3 + Math.PI)) * (0.8 + runK * 0.6) * Math.min(1, m) - c * 1.7;
  T.torX = -0.08 * Math.min(1, m) - 0.28 * runK - c * 0.15 + u.pitch * 0.3 + u.kick * 0.05; T.torY = clamp(angDiff(u.aimYaw, u.yaw), -0.9, 0.9) * 0.7; T.torZ = Math.sin(u.ph) * 0.04 * Math.min(1, m);
  T.headX = u.pitch * 0.4; T.headY = clamp(u.head - T.torY, -1, 1) * 0.8;
  T.shLx = -sw * (0.6 + runK * 0.6) + 0.2; T.shLz = -0.08; T.faL = 0.35 + runK * 0.6;
  T.shRx = 1.35; T.shRz = 0; T.faR = 0.25;
  if (u.alive && !u.crawl) T.torY -= 0.35;
  if (u.crawl) { T.hipsY = 1.2; T.thL = 0.05; T.thR = -0.05; T.snL = -0.1; T.snR = -0.2; T.torX = 0.25; T.torY = 0; T.shLx = 2.9; T.shRx = 2.7; T.faL = 0.2; T.faR = 0.1; T.headX = -0.9; }
  if (!u.alive) {
    u.buckle = Math.min(1, u.buckle + dt * 2.2);
    const bk = u.buckle;
    T.hipsY = 1.2 - 0.35 * bk; T.thL += 0.7 * bk; T.thR += 0.9 * bk; T.snL -= 1.1 * bk; T.snR -= 1.3 * bk;
    T.shLx = 0.2 + 1.6 * bk; T.shLz = -0.5 * bk; T.shRx = 0.4 + 1.2 * bk; T.shRz = 0.6 * bk; T.faL = 0.4; T.faR = 0.3; T.headX = 0.5 * bk; T.torX = -0.4 * bk; T.headY = 0;
  }
  blendPV(u, PV_R, dt * (u.alive ? 10 : 6));
  const v = u.pv;
  r.hips.position.y = v.hipsY;
  r.thL.rotation.set(v.thL, 0, 0); r.thR.rotation.set(v.thR, 0, 0);
  r.snL.rotation.set(v.snL, 0, 0); r.snR.rotation.set(v.snR, 0, 0);
  r.torso.rotation.set(v.torX, v.torY, v.torZ); r.head.rotation.set(v.headX, v.headY, 0);
  r.shL.rotation.set(v.shLx, 0, v.shLz); r.shR.rotation.set(v.shRx, 0, v.shRz);
  r.faL.rotation.set(v.faL, 0, 0); r.faR.rotation.set(v.faR, 0, 0);
  if (u.fall) updateFall(u, dt);
  u.staggerPh += dt * 13;
  r.root.rotation.set(0, u.yaw, u.alive ? Math.sin(u.staggerPh) * u.stagger * 0.1 : 0);
  r.root.position.copy(u.pos);
  if (u.fall) r.tilt.quaternion.setFromAxisAngle(u.fall.ax, u.fall.th); else r.tilt.quaternion.identity();
  if (u.alive && !u.crawl && !u.fall && !u.gone.has('farmR') && !u.gone.has('uarmR')) holdGun(u, true, u.reloadT > 0 ? 'reload' : 'aim', dt);
  else { r.gun.position.set(0.3, 0.3, -0.3); r.gun.rotation.set(-0.9, 0.3, 0); }
}
function aimRobotGun(u) {
  if (!u.alive || !canShoot(u)) return;
  const g = u.rig.gun;
  g.parent.matrixWorld.decompose(_v, _q2, _v2);
  _e.set(u.pitch, u.aimYaw, 0, 'YXZ'); _q.setFromEuler(_e);
  g.quaternion.copy(_q2.invert().multiply(_q));
  g.updateMatrixWorld(true);
}
const SCORCH = new THREE.Color(0x231d18), _c = new THREE.Color(), DEADC = new THREE.Color(0x3a382f), WHITE = new THREE.Color(1, 1, 1), VOFF = new THREE.Color(0.15, 0.03, 0.02);
function renderUnits(dt) {
  for (const k in PT) PT[k].n = 0;
  const flick = (SS.getSimT() * 17) % 1 > 0.5;
  B.rf = (B.rf || 0) + 1;
  const cx = camera.position.x, cz = camera.position.z, zoomed = AIM.mode !== 'hip';
  // детальная модель — только у 16 ближайших (в толпе остальные — упрощённые)
  const tf = Math.tan(camera.fov * Math.PI / 360); let lodD = 52;
  { const ds = _lodD; ds.length = 0; for (const u of units) { const d = (Math.abs(u.pos.x - cx) + Math.abs(u.pos.z - cz)) * tf; if (d < 52) ds.push(d); } if (ds.length > 16) { ds.sort((a, b) => a - b); lodD = ds[15]; } }
  for (const u of units) {
    if ((u.alive && vHid(u)) || u.vcasIn) continue;   // экипаж и десант под бронёй (и раненые в машине) не видны
    const far = !zoomed && !u.chute && Math.abs(u.pos.x - cx) + Math.abs(u.pos.z - cz) > 260;
    if (!far || ((u.id + B.rf) & 1) || !u.pv) {
      if (!isBot(u)) poseHuman(u, far ? dt * 2 : dt); else poseRobot(u, far ? dt * 2 : dt);
      u.right.set(Math.cos(u.yaw), 0, -Math.sin(u.yaw));
      u.rig.root.updateMatrixWorld(true);
    }
    if (isBot(u)) updateLaser(u);
    u.rig.hips.getWorldPosition(u.bc);
    const lodK = (Math.abs(u.pos.x - cx) + Math.abs(u.pos.z - cz)) * tf > lodD;
    for (const p of u.rig.parts) {
      if (u.gone.has(p.zone)) continue;
      if (lodK && p.key === 'r_joint') continue;
      const pt = PT[lodK && p.lod ? p.lod : p.key]; if (pt.n >= pt.max) continue;
      pt.mesh.setMatrixAt(pt.n, p.o.matrixWorld);
      if (u.man && u.team === 'r') _c.copy(OPFOR); else _c.copy(WHITE);
      if (isBot(u)) {
        const Z = u.Z[p.zone];
        if (p.key === 'r_eye') { if (!u.alive || (Z && Z.hp < Z.max * 0.5 && flick)) _c.copy(VOFF); }
        else { if (Z) _c.lerp(SCORCH, (1 - Z.int) * 0.7); if (!u.alive) _c.lerp(SCORCH, 0.45); }
      } else if (u.down) _c.lerp(DEADC, 0.25);
      pt.mesh.setColorAt(pt.n, _c);
      pt.n++;
    }
  }
  // далёкие бойцы: если фигура меньше ~5 пикселей, рисуем тёмную точку-силуэт
  { const H2 = innerHeight / 2 / Math.tan(camera.fov * Math.PI / 360);
    for (const u of units) {
      if ((!u.alive && !u.down) || u.veh) continue;
      const d = Math.hypot(u.pos.x - cx, u.pos.z - cz); if (d < 250) continue;
      const px = 1.8 / d * H2; if (px > 6) continue;
      const bot = isBot(u), ht = bot ? (u.crawl ? 0.5 : 1.25) : u.down ? 0.25 : u.crouch > 0.5 ? 0.65 : 1.0;
      SS.emit(SS.PSY.dot, u.pos.x, u.pos.y + ht, u.pos.z, 0, 0, 0, bot ? 1.1 : 0.9, bot ? 1.1 : 0.9, 0.09, bot ? 0x4a4f56 : u.man && u.team === 'r' ? 0x3a3c40 : 0x30361f, 0.95, 0, 0, 1.6);
    } }
  // в видеопамять — только занятая часть буфера, пустые детали не трогаем
  for (const k in PT) { const p = PT[k], im = p.mesh.instanceMatrix, ic = p.mesh.instanceColor; p.mesh.count = p.n; p.mesh.visible = p.n > 0; if (!p.n) continue; im.updateRange.count = p.n * 16; ic.updateRange.count = p.n * 3; im.needsUpdate = true; ic.needsUpdate = true; }
}
HOOK.onVision = function (m) {
  const hot = m === 'thermal';
  unitMat.emissive.setRGB(hot ? 0.55 : 0, hot ? 0.55 : 0, hot ? 0.55 : 0); vehMat.emissive.setRGB(hot ? 0.3 : 0, hot ? 0.3 : 0, hot ? 0.3 : 0);
  laserMat.opacity = m === 'nvg' ? 1 : 0.8;
};

/* ================= техника: БТР-80 и «Тигр» =================
   Модели из примитивов и «лофтов» (корпус по сечениям). Езда: двигатель и автомат-коробка, инерция, сцепление шин
   (занос на скорости), подвеска (корпус приседает, клюёт и кренится), каждое колесо идёт по рельефу.
   Броня по зонам: лоб / борт / корма / крыша / башня; пробития выводят из строя двигатель, колёса, башню и ранят сидящих внутри.
   В машину садится пехота: отделение игрока — вместе с ним, мотострелки ИИ — на базе, высаживаются перед точкой. */
const VK = {
  tigr: { name: '«Тигр»', short: 'ТИГР', hp: 460, mass: 7800, kw: 160, G: [5.5, 10, 16, 23, 30], f0: 5.5, brake: 7.5, crr: 0.03, cda: 4.5, rev: 6,
    L: 3.3, steer: 0.6, steerV: 11, steerR: 3.4, yawK: 8, grip: 0.85, len: 5.7, wid: 2.4, wr: 0.5, swim: false, pitchK: 0.011, rollK: 0.016, eng: 'f',
    arm: { f: 4200, s: 3600, r: 3600, t: 2500, tur: 2500 }, rpg: { f: 0.95, s: 1.2, r: 1.25, t: 1.2, tur: 1 }, blast: 0.3, nearK: 0.8, grenK: 0.35,
    seats: { drive: [-0.5, 0.9, -0.35], gun: [0, 1.02, 0.62], pass: [0.35, 0.9, 1.0] }, cap: 4, open: true,
    camD: 8.5, camH: 3.0, respawn: 60, wpn: ['kordv'], trav: 3.2, stab: 0.2, elev: [-0.2, 0.95], sight: [0, 0.6, 0.45], turY: 2.22, turZ: 0.62,
    boxes: [[[-1.2, 0.5, -2.85], [1.2, 2.2, 2.85]]], doorZ: [-0.1, 1.1],
    wheels: [[-1.0, -1.65, 1], [1.0, -1.65, 1], [-1.0, 1.65, 0], [1.0, 1.65, 0]] },
  btr: { name: 'БТР-80', short: 'БТР-80', hp: 1000, mass: 13600, kw: 191, G: [4, 8, 12.5, 17, 22], f0: 4.5, brake: 6, crr: 0.035, cda: 6.5, rev: 4.5,
    L: 2.9, steer: 0.55, steerV: 10, steerR: 2.6, yawK: 6.5, grip: 0.8, len: 7.65, wid: 2.9, wr: 0.56, swim: true, pitchK: 0.008, rollK: 0.011, eng: 'r',
    arm: { f: 13000, s: 5500, r: 4500, t: 4000, tur: 5500 }, rpg: { f: 0.65, s: 1.0, r: 1.3, t: 1.15, tur: 0.9 }, blast: 0.05, nearK: 0.5, grenK: 0.1,
    seats: { drive: [-0.55, 0.95, -2.7], gun: [0, 1.3, -0.9], pass: [0, 0.95, 0.9] }, cap: 7, smk: 6,
    camD: 11.5, camH: 4.2, respawn: 120, wpn: ['kpvt', 'pkt'], trav: 2.1, stab: 0.4, elev: [-0.07, 0.95], sight: [-0.3, 0.42, -0.1], turY: 2.0, turZ: -0.9,
    boxes: [[[-1.45, 0.47, -3.85], [1.45, 2.02, 3.8]], [[-0.72, 2.0, -1.62], [0.72, 2.45, -0.18]]], doorZ: [0.07],
    wheels: [-2.05, -0.7, 0.83, 2.18].flatMap((z, i) => [[-1.3, z, i === 0 ? 1 : i === 1 ? 0.62 : 0], [1.3, z, i === 0 ? 1 : i === 1 ? 0.62 : 0]]) },
  // Ми-24: пилот — пушечные контейнеры 23 мм и НАР С-8, наводчик — носовой пулемёт 12,7 мм, десант 8 чел.
  heli: { name: 'Ми-24', short: 'Ми-24', hp: 1000, mass: 9000, kw: 3200, G: [60], f0: 5, brake: 6, crr: 0.03, cda: 4, rev: 15, air: true,
    L: 5, steer: 0, steerV: 10, steerR: 2, yawK: 6, grip: 0.8, len: 15, wid: 6.4, wr: 0.36, swim: false, pitchK: 0, rollK: 0, eng: 't',
    nar: 80, upk: 400, g30: 250, vMax: 62,
    arm: { f: 4500, s: 4200, r: 3800, t: 3800, tur: 3800 }, rpg: { f: 0.75, s: 0.85, r: 0.95, t: 0.9, tur: 0.85 }, blast: 0.08, nearK: 0.9, grenK: 0.3,
    seats: { drive: [0, 1.9, -3.0], gun: [0, 1.4, -4.5], pass: [0, 1.2, 0.4] }, cap: 8,
    camD: 17, camH: 7.2, respawn: 180, wpn: ['kordv'], trav: 2.6, stab: 0.92, elev: [-1.05, 0.22], sight: [0, -0.42, -0.62], turY: 0.86, turZ: -4.9,
    boxes: [[[-1.05, 0.6, -6.1], [1.05, 3.4, 3.0]], [[-0.4, 1.9, 3.0], [0.4, 3.0, 9.6]]], doorZ: [-0.6, 0.8],
    wheels: [[0, -4.1, 0], [-1.5, 1.7, 0], [1.5, 1.7, 0]] },
  // БМП-2: гусеницы (разворот на месте), 30-мм пушка 2А42 + ПКТ, ПТУР «Конкурс» (4 ракеты), десант 7 чел. через кормовые двери, плавает
  bmp: { name: 'БМП-2', short: 'БМП-2', hp: 900, mass: 14300, kw: 220, G: [4.5, 8.5, 13, 18, 24], f0: 5, brake: 7, crr: 0.05, cda: 6, rev: 4,
    L: 3, steer: 0.42, steerV: 7, steerR: 1.5, yawK: 6.5, grip: 0.9, len: 6.7, wid: 3.15, wr: 0.33, swim: true, pitchK: 0.008, rollK: 0.01, eng: 'f',
    track: true, trR: 1.1, atgm: 6,
    arm: { f: 9000, s: 4500, r: 3800, t: 3800, tur: 5500 }, rpg: { f: 0.8, s: 1.1, r: 1.3, t: 1.2, tur: 0.95 }, blast: 0.05, nearK: 0.5, grenK: 0.1,
    seats: { drive: [-0.75, 1.0, -2.2], gun: [0.2, 1.5, -0.45], pass: [0, 1.0, 1.8] }, cap: 7, smk: 6,
    camD: 11, camH: 4.2, respawn: 150, wpn: ['2a42', 'pkt'], trav: 1.8, stab: 0.85, elev: [-0.09, 1.2], sight: [-0.4, 0.62, -0.35], turY: 1.86, turZ: -0.45,
    boxes: [[[-1.45, 0.4, -3.4], [1.45, 1.86, 3.3]], [[-0.85, 1.86, -1.25], [0.85, 2.42, 0.35]]], doorZ: [2.7],
    wheels: [-2.45, -1.5, -0.55, 0.4, 1.35, 2.3].flatMap((z) => [[-1.36, z, 0], [1.36, z, 0]]) },
};
const AMMO0 = { kpvt: 1000, pkt: 3000, kordv: 900, '2a42': 800 };
const vehMat = SS.matPatch(LIT({ vertexColors: true }, 0x2a2a26));
const wreckMat = SS.matPatch(new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x3a342e }));
const VGEO = {};
const MI = (it, id) => { it[2] = id; return it; };
// корпус по сечениям: каждое сечение — {z, p:[[x,y]…]} с одинаковым числом точек (выпуклый многоугольник), торцы закрыты
function LOFT(secs, c) {
  const pos = [], n = secs[0].p.length;
  const P = (s, i) => [s.p[i][0], s.p[i][1], s.z];
  for (let k = 0; k < secs.length - 1; k++) {
    const a = secs[k], b = secs[k + 1];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a0 = P(a, i), a1 = P(a, j), b0 = P(b, i), b1 = P(b, j); pos.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1); }
  }
  const cap = (s, flip) => { const c0 = P(s, 0); for (let i = 1; i < n - 1; i++) { const p1 = P(s, i), p2 = P(s, i + 1); if (flip) pos.push(...c0, ...p2, ...p1); else pos.push(...c0, ...p1, ...p2); } };
  cap(secs[0], false); cap(secs[secs.length - 1], true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // направление обхода: если нормали смотрят внутрь — переворачиваем
  g.computeVertexNormals(); const nr = g.attributes.normal.array, ps = g.attributes.position.array; let dotS = 0;
  for (let i = 0; i < ps.length; i += 9) { const cx = (ps[i] + ps[i + 3] + ps[i + 6]) / 3, cy = (ps[i + 1] + ps[i + 4] + ps[i + 7]) / 3 - 1.2; dotS += cx * nr[i] + cy * nr[i + 1]; }
  if (dotS < 0) { for (let i = 0; i < ps.length; i += 9) for (let k = 0; k < 3; k++) { const t = ps[i + 3 + k]; ps[i + 3 + k] = ps[i + 6 + k]; ps[i + 6 + k] = t; } }
  return [g, c];
}
const hexS = (z, xb, yb, xw, yw, xr, yr) => ({ z, p: [[-xb, yb], [-xw, yw], [-xr, yr], [xr, yr], [xw, yw], [xb, yb]] });
function vehGeo(kind, team) {
  const key = kind + team; if (VGEO[key]) return VGEO[key];
  const OL = team === 'h' ? 0x4b5636 : 0x63675c, OD = team === 'h' ? 0x3a4529 : 0x4f534a, DK = 0x24272c, GL = 0x1b2024, TR = 0x161616, LT = 0xd8d0bc, RB = 0x1c1c1c;
  const M = (it) => MI(it, 12), R = (it) => MI(it, 3), G = (it) => MI(it, 3);
  const o = {};
  if (kind === 'tigr') {
    // «Тигр»: капот спереди, гранёная кабина, вертикальная корма
    o.body = merge([
      M(LOFT([
        hexS(-2.85, 1.08, 0.62, 1.12, 1.05, 0.98, 1.22), hexS(-2.62, 1.18, 0.55, 1.2, 1.15, 1.06, 1.42), hexS(-1.2, 1.18, 0.55, 1.2, 1.2, 1.08, 1.52),
        hexS(-0.5, 1.18, 0.55, 1.2, 1.25, 1.02, 2.22), hexS(2.85, 1.18, 0.55, 1.2, 1.25, 1.02, 2.18),
      ], OL)),
      // лобовое стекло, боковые окна, решётка, фары, бампер с лебёдкой
      G(BX(1.86, 0.05, 0.86, 0, 1.87, -0.86, GL, -0.91)),
      ...[-1, 1].flatMap((s) => [
        G(BX(0.04, 0.42, 0.75, s * 1.12, 1.72, -0.05, GL, 0, 0, -s * 0.15)), G(BX(0.04, 0.42, 0.75, s * 1.12, 1.72, 1.0, GL, 0, 0, -s * 0.15)), G(BX(0.04, 0.38, 0.5, s * 1.12, 1.72, 2.2, GL, 0, 0, -s * 0.15)),
        M(BX(0.04, 1.0, 0.04, s * 1.205, 0.98, 0.48, OD)), M(BX(0.04, 0.06, 1.0, s * 1.205, 1.0, -0.06, OD)), M(BX(0.04, 0.06, 1.0, s * 1.205, 1.0, 1.06, OD)),   // двери
        M(BX(0.28, 0.08, 1.15, s * 1.12, 1.18, -1.65, OD)), M(BX(0.28, 0.08, 1.15, s * 1.12, 1.18, 1.65, OD)),   // крылья над колёсами
        M(BX(0.22, 0.42, 0.06, s * 1.18, 0.98, -2.2, OD)), M(BX(0.22, 0.42, 0.06, s * 1.18, 0.98, -1.1, OD)), M(BX(0.22, 0.42, 0.06, s * 1.18, 0.98, 1.1, OD)), M(BX(0.22, 0.42, 0.06, s * 1.18, 0.98, 2.2, OD)),
        MI(CY(0.1, 0.1, 0.06, s * 0.72, 1.12, -2.87, LT, Math.PI / 2), 6), M(BX(0.36, 0.2, 0.06, s * 0.72, 1.12, -2.86, DK)),
        M(BX(0.05, 0.28, 0.05, s * 1.25, 1.75, -0.6, DK)), M(BX(0.03, 0.16, 0.22, s * 1.28, 1.86, -0.62, GL)),   // зеркала
      ]),
      M(BX(1.6, 0.36, 0.05, 0, 0.92, -2.88, DK)), ...[-0.6, -0.3, 0, 0.3, 0.6].map((x) => M(BX(0.05, 0.3, 0.06, x, 0.92, -2.9, RB))),
      M(BX(2.2, 0.22, 0.26, 0, 0.62, -2.95, DK)), M(CY(0.12, 0.12, 0.5, 0, 0.66, -3.05, RB, 0, 0, Math.PI / 2)),
      M(BX(2.24, 0.2, 0.2, 0, 0.62, 2.9, DK)), M(BX(1.2, 0.85, 0.05, 0, 1.4, 2.88, OD)), G(BX(0.5, 0.3, 0.03, 0, 1.75, 2.9, GL)),
      R(CY(0.4, 0.4, 0.22, 0.6, 1.25, 2.98, TR, Math.PI / 2, 0, 0, 12)),   // запаска на корме
      M(BX(1.9, 0.05, 2.9, 0, 2.21, 1.2, OD)), M(CY(0.012, 0.012, 1.5, 0.95, 2.95, 2.55, DK)), M(BX(0.1, 0.1, 0.1, 0.95, 2.24, 2.55, DK)), M(CY(0.42, 0.42, 0.1, 0, 2.25, 0.62, DK, 0, 0, 0, 14)),   // крыша, погон люка
      M(BX(0.9, 0.06, 0.6, 0, 1.53, -1.9, OD)), M(BX(0.5, 0.04, 0.4, 0, 1.56, -1.9, DK)),   // воздухозаборник на капоте
    ]);
    o.wheel = merge([R(CY(0.5, 0.5, 0.38, 0, 0, 0, TR, 0, 0, Math.PI / 2, 16)), M(CY(0.26, 0.26, 0.4, 0, 0, 0, OD, 0, 0, Math.PI / 2, 10)), M(CY(0.09, 0.09, 0.42, 0, 0, 0, DK, 0, 0, Math.PI / 2, 6)),
      ...[0, 1, 2, 3, 4, 5].map((i) => R(BX(0.4, 0.07, 0.16, 0, 0, 0, TR, i * Math.PI / 6)))]);
    // турель с «Кордом» и щитком
    o.tur = merge([M(CY(0.46, 0.46, 0.12, 0, 0.05, 0, OD, 0, 0, 0, 14)), M(BX(0.08, 0.36, 0.08, 0, 0.27, -0.25, DK)), M(BX(0.9, 0.5, 0.05, 0, 0.55, -0.48, OD, -0.12)), M(BX(0.25, 0.4, 0.05, -0.55, 0.52, -0.38, OD, -0.12, 0.5)), M(BX(0.25, 0.4, 0.05, 0.55, 0.52, -0.38, OD, -0.12, -0.5))]);
    o.barrel = merge([M(BX(0.14, 0.18, 0.75, 0, 0, 0.05, DK)), M(CY(0.03, 0.035, 1.1, 0, 0.02, -0.85, DK, Math.PI / 2)), M(CY(0.05, 0.05, 0.14, 0, 0.02, -1.42, DK, Math.PI / 2)), M(BX(0.16, 0.2, 0.22, 0.17, -0.02, 0.05, OD)), M(BX(0.04, 0.12, 0.2, -0.06, 0.13, 0.25, DK))]);
    o.muzZ = -1.5; o.pivY = 0.42; o.pivZ = -0.1;
  } else if (kind === 'bmp') {
    // БМП-2: низкий корпус с длинным пологим лбом (рёбра волноотражателя), башня посередине, гусеницы на 6 катках
    o.body = merge([
      M(BX(2.9, 0.62, 6.3, 0, 0.78, 0.05, OL)), M(BX(2.9, 0.76, 4.75, 0, 1.47, 0.82, OL)),
      M(BX(2.9, 0.09, 2.12, 0, 1.47, -2.43, OL, -0.37)), M(BX(2.9, 0.09, 0.82, 0, 0.75, -3.18, OD, 1.05)),
      ...[-0.9, -0.3, 0.3, 0.9].map((x) => M(BX(0.06, 0.08, 1.6, x, 1.47, -2.3, OD, -0.37))),   // рёбра на лобовом листе
      M(BX(1.6, 0.05, 0.3, 0, 1.16, -3.32, OD, -0.37)),   // волноотражательный щиток
      ...[-1, 1].flatMap((s) => [
        R(BX(0.44, 0.7, 6.55, s * 1.36, 0.47, 0, TR)), R(BX(0.46, 0.06, 6.0, s * 1.36, 0.84, 0, TR)),   // гусеницы
        M(BX(0.52, 0.05, 6.6, s * 1.38, 1.12, 0.02, OD)),   // надгусеничные полки
        ...[-2.6, -1.0, 0.6, 2.2].map((z) => M(BX(0.5, 0.36, 0.7, s * 1.38, 1.33, z + 0.3, OD))),   // ящики-баки на полках
        MI(CY(0.07, 0.07, 0.07, s * 1.0, 1.25, -3.26, LT, Math.PI / 2), 6), M(BX(0.2, 0.16, 0.08, s * 1.0, 1.25, -3.24, DK)),   // фары
        ...[-1.6, -0.4, 0.8, 2.0].map((z) => M(CY(0.06, 0.06, 0.08, s * 1.46, 1.55, z, DK, 0, 0, Math.PI / 2))),   // амбразуры
        M(BX(0.6, 0.05, 1.5, s * 0.6, 1.87, 1.9, OD)),   // люки десанта
        M(BX(0.62, 1.05, 0.06, s * 0.55, 1.18, 3.24, OD)), M(BX(0.12, 0.08, 0.08, s * 0.32, 1.2, 3.29, DK)),   // кормовые двери
      ]),
      M(BX(0.7, 0.05, 0.7, -0.75, 1.88, -1.55, OD)), G(BX(0.36, 0.05, 0.12, -0.75, 1.91, -1.85, GL)),   // люк механика-водителя
      M(BX(1.2, 0.06, 0.5, 0.65, 1.88, -1.6, DK)),   // жалюзи МТО
      M(CY(0.02, 0.02, 1.4, -1.1, 2.55, 0.7, DK)),
    ]);
    o.wheel = merge([R(CY(0.33, 0.33, 0.2, 0, 0, 0, TR, 0, 0, Math.PI / 2, 14)), M(CY(0.22, 0.22, 0.22, 0, 0, 0, OD, 0, 0, Math.PI / 2, 10)), M(CY(0.06, 0.06, 0.24, 0, 0, 0, DK, 0, 0, Math.PI / 2, 6))]);
    // башня: конус, маска пушки, ПТУР «Конкурс» на крыше, дымовые гранатомёты по бокам
    o.tur = merge([M(CY(0.78, 0.98, 0.52, 0, 0.26, 0, OL, 0, 0, 0, 14)), M(CY(0.55, 0.78, 0.08, 0, 0.56, 0, OD, 0, 0, 0, 14)),
      M(BX(0.62, 0.36, 0.3, 0, 0.3, -0.92, OD)), M(BX(0.22, 0.2, 0.3, -0.4, 0.62, -0.32, DK)), G(BX(0.16, 0.1, 0.04, -0.4, 0.64, -0.48, GL)),
      M(BX(0.12, 0.16, 0.16, 0.3, 0.66, -0.15, DK)), M(CY(0.075, 0.075, 1.35, 0.32, 0.8, -0.25, OD, Math.PI / 2)), M(CY(0.085, 0.085, 0.08, 0.32, 0.8, -0.95, DK, Math.PI / 2)),
      ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => M(CY(0.045, 0.045, 0.26, s * (0.66 + i * 0.06), 0.32 + i * 0.05, 0.45, DK, -0.55, 0, s * 0.35))))]);
    o.barrel = merge([M(CY(0.07, 0.08, 0.5, 0, 0, -0.3, DK, Math.PI / 2)), M(CY(0.045, 0.05, 2.2, 0, 0, -1.6, DK, Math.PI / 2)), M(CY(0.06, 0.06, 0.16, 0, 0, -2.74, DK, Math.PI / 2)),
      M(CY(0.07, 0.07, 0.18, 0, 0, -1.0, DK, Math.PI / 2)), M(CY(0.022, 0.022, 0.6, 0.18, 0.02, -0.55, DK, Math.PI / 2))]);
    o.muzZ = -2.84; o.pivY = 0.3; o.pivZ = -0.92;
  } else {
    // БТР-80: гранёный корпус (нижние борта сходятся к днищу, верхние — к крыше), клиновидный нос, башня БПУ-1
    o.body = merge([
      M(LOFT([
        hexS(-3.85, 0.85, 0.98, 1.2, 1.1, 0.88, 1.24), hexS(-3.15, 0.9, 0.5, 1.42, 1.2, 1.0, 1.6), hexS(-2.2, 0.9, 0.47, 1.45, 1.25, 1.02, 2.0),
        hexS(2.9, 0.9, 0.47, 1.45, 1.25, 1.02, 2.0), hexS(3.8, 0.9, 0.72, 1.42, 1.2, 1.0, 1.85),
      ], OL)),
      // смотровые люки водителя и командира, фары, волноотражательный щиток
      ...[-1, 1].flatMap((s) => [
        M(BX(0.62, 0.05, 0.58, s * 0.5, 1.85, -2.62, OD, -0.42)), G(BX(0.5, 0.04, 0.42, s * 0.5, 1.88, -2.64, GL, -0.42)),
        MI(CY(0.08, 0.08, 0.07, s * 0.8, 1.32, -3.6, LT, Math.PI / 2), 6), M(BX(0.22, 0.2, 0.08, s * 0.8, 1.32, -3.58, DK)),
        // двери между 2-й и 3-й осями на нижнем скосе борта, бойницы и приборы на верхнем
        M(BX(0.05, 0.85, 0.95, s * 1.19, 0.86, 0.07, OD, 0, 0, s * 0.61)), M(BX(0.03, 0.1, 0.12, s * 1.27, 0.9, 0.35, DK, 0, 0, s * 0.61)),
        ...[-1.6, -0.6, 0.7, 1.7].map((z) => M(CY(0.07, 0.07, 0.08, s * 1.24, 1.55, z, DK, 0, 0, s * (Math.PI / 2 - 0.52)))),
        ...[-1.2, 1.2].map((z) => G(BX(0.03, 0.1, 0.22, s * 1.22, 1.72, z, GL, 0, 0, -s * 0.52))),
        M(BX(0.06, 0.1, 6.3, s * 1.43, 1.25, -0.05, OD)),   // кромка борта
        M(BX(0.42, 0.06, 0.7, s * 0.68, 2.03, 2.6, DK)), M(BX(0.42, 0.06, 0.7, s * 0.68, 2.03, 1.7, DK)),   // жалюзи моторного отделения
        M(BX(0.5, 0.05, 0.5, s * 0.55, 2.02, 0.6, OD)), M(BX(0.5, 0.05, 0.5, s * 0.55, 2.02, -2.0, OD)),   // люки десанта и водителя
      ]),
      M(BX(2.1, 0.05, 0.55, 0, 1.38, -3.47, OD, -0.95)), M(BX(1.6, 0.1, 0.1, 0, 1.05, -3.8, DK)),
      M(BX(1.6, 0.6, 0.05, 0, 1.32, 3.82, OD, 0.25)), M(CY(0.22, 0.22, 0.12, 0, 0.85, 3.85, DK, Math.PI / 2, 0, 0, 10)),   // корма, водомёт
      M(BX(0.12, 0.12, 2.2, 1.2, 2.05, 0.9, DK)), M(CY(0.03, 0.03, 1.6, -1.1, 2.8, 3.0, DK)),   // поручень, антенна
      M(BX(0.9, 0.08, 0.4, -0.6, 2.06, 3.2, OD)),
    ]);
    o.wheel = merge([R(CY(0.56, 0.56, 0.42, 0, 0, 0, TR, 0, 0, Math.PI / 2, 16)), M(CY(0.28, 0.28, 0.44, 0, 0, 0, OD, 0, 0, Math.PI / 2, 10)), M(CY(0.1, 0.1, 0.46, 0, 0, 0, DK, 0, 0, Math.PI / 2, 6)),
      ...[0, 1, 2, 3, 4, 5].map((i) => R(BX(0.44, 0.08, 0.18, 0, 0, 0, TR, i * Math.PI / 6)))]);
    // башня БПУ-1: усечённый конус, маска пулемётов, прицел, дымовые гранатомёты сзади
    o.tur = merge([M(CY(0.56, 0.74, 0.42, 0, 0.21, 0, OL, 0, 0, 0, 14)), M(CY(0.5, 0.56, 0.05, 0, 0.44, 0, OD, 0, 0, 0, 14)),
      M(BX(0.56, 0.34, 0.26, 0, 0.24, -0.68, OD)), M(BX(0.2, 0.16, 0.22, -0.32, 0.5, -0.2, DK)), G(BX(0.14, 0.08, 0.04, -0.32, 0.52, -0.32, GL)),
      ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => M(CY(0.045, 0.045, 0.28, s * (0.42 + i * 0.07), 0.3 + i * 0.03, 0.55, DK, -0.6, 0, s * 0.3))))]);
    o.barrel = merge([M(CY(0.07, 0.075, 0.6, 0, 0, -0.35, DK, Math.PI / 2)), M(CY(0.042, 0.048, 1.7, 0, 0, -1.4, DK, Math.PI / 2)), M(CY(0.06, 0.06, 0.2, 0, 0, -2.3, DK, Math.PI / 2)),
      M(CY(0.025, 0.025, 0.7, 0.2, -0.02, -0.6, DK, Math.PI / 2))]);
    o.muzZ = -2.42; o.pivY = 0.25; o.pivZ = -0.72;
  }
  if (kind === 'heli') heliGeo(o, OL, OD, DK, GL, M, R, G, LT);
  return (VGEO[key] = o);
}
function vehMake(kind, team, pos, yaw) {
  const K = VK[kind], G = vehGeo(kind, team), g = new THREE.Group(); g.rotation.order = 'YXZ';
  const hull = new THREE.Group(); g.add(hull);   // корпус на подвеске
  const body = new THREE.Mesh(G.body, vehMat); body.castShadow = SHD; body.receiveShadow = SHD; hull.add(body);
  const wim = new THREE.InstancedMesh(G.wheel, vehMat, K.wheels.length); wim.castShadow = SHD; wim.frustumCulled = false; g.add(wim);   // все колёса — один вызов отрисовки
  const wheels = K.wheels.map(([x, z, f]) => ({ x, z, f, y: K.wr, dy: 0, rot: 0 }));
  const tur = new THREE.Group(); tur.position.set(0, K.turY, K.turZ); const tm = new THREE.Mesh(G.tur, vehMat); tm.castShadow = SHD; tur.add(tm); tur.userData.m = tm;
  const gunPiv = new THREE.Group(); gunPiv.position.set(0, G.pivY, G.pivZ); gunPiv.add(new THREE.Mesh(G.barrel, vehMat));
  const muz = new THREE.Object3D(); muz.position.set(0, 0, G.muzZ); gunPiv.add(muz); tur.add(gunPiv); hull.add(tur);
  const sight = new THREE.Object3D(); sight.position.set(K.sight[0], K.sight[1], K.sight[2]); tur.add(sight);
  scene.add(g);
  const c = new V3(), u = new V3(1, 0, 0), n = new V3(0, 0, 1);
  const am = {}; for (const w of K.wpn) am[w] = AMMO0[w];
  const v = { kind, K, team, pos: pos.clone(), yaw, pitch: 0, roll: 0, sp: 0, vl: 0, yr: 0, steer: 0, gear: 1, rpm: 0.15, shiftT: 0, revT: 0, aL: 0, hp: K.hp, alive: true,
    g, hull, body, wheels, wim, tur, gunPiv, muz, sight, sus: { p: 0, pv: 0, r: 0, rv: 0 }, sys: { eng: 1, tur: 1, whl: 1 }, fire: 0,
    crew: { drive: null, gun: null }, pass: [], boxes: K.boxes.map(([mn, mx]) => ({ c, u, n, mn: mn.slice(), mx: mx.slice() })),
    wp: W_(K.wpn[0]), gunW: K.wpn[0], am, mag: {}, relT: 0, mode: 'support', smk: K.smk || 0, atgm: K.atgm || 0,
    ai: { t: 0, stuck: 0, rev: 0, revS: 1, off: 0, offT: 0, dest: null, arr: false }, smT: 0, home: { pos: pos.clone(), yaw }, idleT: 0, deadT: 0, respT: 0, crewT: 0, vel: new V3(), wT: 0, lastYaw: yaw, lastP: 0 };
  for (const w of K.wpn) v.mag[w] = W_(w).mag;
  if (K.air) heliInit(v, G);
  vehGround(v, 1); vehWheels(v, true); VEH.push(v);
  return v;
}
const vHid = (u) => !!(u.veh && !(u.seat === 'gun' && u.veh.K.open));   // боец внутри машины (не виден и не поражается пулей напрямую)
// высота, наклон и крен по четырём точкам опоры; коробки попаданий — за корпусом
function vehGround(v, k) {
  const K = v.K, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw), hl = K.len * 0.36, hw = K.wid * 0.4;
  const hf = terrainG(v.pos.x + fx * hl, v.pos.z + fz * hl), hb = terrainG(v.pos.x - fx * hl, v.pos.z - fz * hl), hr = terrainG(v.pos.x + rx * hw, v.pos.z + rz * hw), hL = terrainG(v.pos.x - rx * hw, v.pos.z - rz * hw);
  let y = Math.max((hf + hb + hr + hL) / 4, terrainG(v.pos.x, v.pos.z) - 0.05);
  v.swim = K.swim && y < -2.25; if (v.swim) y = -2.25 + Math.sin(B.t * 1.3 + v.pos.x) * 0.04;   // БТР плавает: корпус над водой
  const kk = Math.min(1, k);
  v.pos.y += (y - v.pos.y) * kk;
  const tp = v.swim ? v.pitch * 0.9 : Math.atan2(hf - hb, 2 * hl), tr = v.swim ? v.roll * 0.9 : Math.atan2(hr - hL, 2 * hw);
  v.pitch += (tp - v.pitch) * kk; v.roll += (tr - v.roll) * kk;
  v.g.position.copy(v.pos); v.g.rotation.set(v.pitch, v.yaw, v.roll);
  v.hull.rotation.set(v.sus.p, 0, v.sus.r);
  const b = v.boxes[0]; b.c.copy(v.pos); b.u.set(rx, 0, rz); b.n.set(-fx, 0, -fz);
}
const _wd = new THREE.Object3D(); _wd.rotation.order = 'YXZ';
// колёса: каждое опускается/поднимается по рельефу под собой (ход подвески), передние поворачиваются
function vehWheels(v, full) {
  const K = v.K, c = Math.cos(v.yaw), s = Math.sin(v.yaw), sp = Math.sin(v.pitch), sr = Math.sin(v.roll);
  v.wheels.forEach((w, i) => {
    if (full || ((i + v.wT) & 1) === 0) {
      const wx = v.pos.x + w.x * c + w.z * s, wz = v.pos.z - w.x * s + w.z * c, plane = v.pos.y + K.wr - w.z * sp + w.x * sr;
      const want = v.swim ? -0.25 : clamp(terrainG(wx, wz) + K.wr - plane, -0.2, 0.16);
      w.dy += (want - w.dy) * (full ? 1 : 0.5);
    }
    _wd.position.set(w.x, K.wr + w.dy, w.z); _wd.rotation.set(w.rot, w.f ? -v.steer * w.f : 0, 0); _wd.updateMatrix(); v.wim.setMatrixAt(i, _wd.matrix);
  });
  v.wim.instanceMatrix.needsUpdate = true; v.wT++;
}
function seatPos(v, seat, out) { const s = v.K.seats[seat] || v.K.seats.pass, c = Math.cos(v.yaw), sn = Math.sin(v.yaw); return out.set(v.pos.x + s[0] * c + s[2] * sn, v.pos.y + s[1], v.pos.z - s[0] * sn + s[2] * c); }
const _vc = [], _vs0 = new V3(), _vs1 = new V3();
// упрётся ли машина во что-нибудь в новом положении: дома, стенки, валуны, деревья, другая техника, край карты
function vehBlocked(v, x, z, yaw) {
  const K = v.K, hl = K.len / 2, hw = K.wid / 2, c = Math.cos(yaw), s = Math.sin(yaw), gy = terrainG(x, z) + 0.75;
  if (B.match && !inArena({ x, z }, 3)) return 'edge';
  if (!B.match && (Math.abs(x) > 690 || z < -2290 || z > 550)) return 'edge';
  if (B.match && ADVM()) { const eb = B.wm[enemyTeam(v.team)]; if (Math.hypot(x - eb[0], z - eb[1]) < 55) return 'edge'; }
  const P4 = [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
  _vc.length = 0; for (const cv of covers) if (Math.abs(cv.c.x - x) < 14 && Math.abs(cv.c.z - z) < 14 && cv.h > 0.45) _vc.push(cv);
  for (let i = 0; i < 4; i++) {
    const a = P4[i], b2 = P4[(i + 1) % 4]; _vs0.set(a[0], gy, a[1]); _vs1.set(b2[0], gy, b2[1]);
    for (const cv of _vc) { const sy = cv.c.y; _vs0.y = Math.max(gy, sy + 0.35); _vs1.y = _vs0.y; if (segBox(cv, _vs0, _vs1) != null) return 'wall'; }
    _vs0.y = gy; _vs1.y = gy; if (SS.obstHit(_vs0, _vs1) != null) return 'tree';
    for (const o of VEH) { if (o === v || Math.abs(o.pos.x - x) > 12 || Math.abs(o.pos.z - z) > 12) continue; _vs0.y = o.pos.y + 1; _vs1.y = o.pos.y + 1; if (segBox(o.boxes[0], _vs0, _vs1) != null) return 'veh'; }
  }
  return null;
}
/* --- ходовая: двигатель, коробка, тормоза, сцепление шин, подвеска ---
   thr: газ (+) / тормоз-назад (−); str: руль (+ вправо). Скорость — вектор в мире: при резком повороте на скорости
   шины не удерживают машину и её сносит наружу (занос), на мокром и в воде — сильнее. */
function vehDrive(v, thr, str, dt) {
  if (v.K.air) { heliFly(v, thr, str, dt); return; }
  const K = v.K, S0 = v.sys;
  if (!v.alive) { thr = 0; str = 0; }
  const gh = terrainG(v.pos.x, v.pos.z), wet = gh < -0.9, swim = v.swim, mud = wet && !swim;
  const grip = K.grip * (0.6 + 0.4 * S0.whl) * (mud ? 0.72 : 1) * (swim ? 0.25 : 1), gG = grip * 9.8;
  // --- руль: максимальный угол уменьшается с ростом скорости, поворачивается с конечной скоростью
  const sAbs = Math.abs(v.sp);
  let st = str * K.steer / (1 + (sAbs / K.steerV) * (sAbs / K.steerV));
  if (S0.whl < 0.6) st += (0.6 - S0.whl) * 0.12;   // пробитые колёса тянут в сторону
  v.steer += clamp(st - v.steer, -K.steerR * dt, K.steerR * dt);
  // --- курс: кинематика «велосипеда», ограниченная сцеплением
  let yt = swim ? -str * 0.32 * clamp(v.sp / 1.5, -1, 1) : K.track ? -str * K.trR * (S0.whl < 0.3 ? 0.3 : 1) * (1 - 0.5 * clamp(sAbs / 15, 0, 1)) * (v.sp < -0.5 ? -1 : 1) : -v.sp * Math.tan(v.steer) / K.L;
  if (!swim && !K.track && sAbs > 0.5) { const lim = gG * 1.3 / sAbs; yt = clamp(yt, -lim, lim); }
  v.yr += (yt - v.yr) * Math.min(1, dt * K.yawK);
  const ny = v.yaw + v.yr * dt;
  // --- скорость в осях машины после поворота
  const fx = -Math.sin(ny), fz = -Math.cos(ny), rx = Math.cos(ny), rz = -Math.sin(ny);
  let vf = v.vel.x * fx + v.vel.z * fz, vl = v.vel.x * rx + v.vel.z * rz;
  // --- коробка: автомат, задний ход после короткой остановки
  const G = K.G, mov = vf;
  if (thr > 0.1) { v.revT = 0; if (v.gear < 1 && mov > -0.8) { v.gear = 1; v.shiftT = 0.25; } }
  else if (thr < -0.1) { if (mov < 0.6) { v.revT += dt; if (v.gear !== -1 && v.revT > 0.3) { v.gear = -1; v.shiftT = 0.3; } } }
  else v.revT = 0;
  if (v.gear >= 1) {
    const top = G[v.gear - 1];
    if (v.shiftT <= 0 && v.gear < G.length && vf > top * 0.93 && thr > 0.2) { v.gear++; v.shiftT = K.mass > 10000 ? 0.55 : 0.35; }
    else if (v.shiftT <= 0 && v.gear > 1 && vf < G[v.gear - 2] * 0.5) { v.gear--; v.shiftT = 0.25; }
  }
  v.shiftT = Math.max(0, v.shiftT - dt);
  const topG = v.gear >= 1 ? G[v.gear - 1] : K.rev;
  v.rpm = v.gear === 0 ? 0.15 : clamp(Math.abs(vf) / topG, 0.15, 1.05) * (v.shiftT > 0 ? 0.8 : 1);
  if (Math.abs(vf) < 0.5 && Math.abs(thr) > 0.1) v.rpm = Math.max(v.rpm, 0.2 + Math.abs(thr) * 0.35);
  // --- силы вдоль корпуса
  const m = K.mass, pw = S0.eng <= 0 ? 0 : K.kw * 1000 * (S0.eng < 0.5 ? 0.35 + S0.eng : 1) * (v.hp < K.hp * 0.25 ? 0.6 : 1);
  const vmaxK = 0.55 + 0.45 * S0.whl;
  let F = 0;
  if (swim) F = thr * m * 0.45 * (S0.eng > 0 ? 1 : 0) - Math.sign(vf) * vf * vf * m * 0.45 / 7.5;   // водомёт: ~10 км/ч
  else {
    const fMax = Math.min(m * K.f0, grip * m * 9.8 * 0.85);
    const goingFwd = v.gear >= 1, braking = (thr < -0.1 && vf > 0.4) || (thr > 0.1 && vf < -0.4);
    if (braking) F = -Math.sign(vf) * Math.min(K.brake * m * Math.abs(thr), grip * m * 9.8);
    else if (thr > 0.1 && goingFwd && v.shiftT <= 0 && vf < G[G.length - 1] * vmaxK) F = thr * Math.min(fMax, pw / Math.max(Math.abs(vf), 1.5));
    else if (thr < -0.1 && v.gear === -1 && v.shiftT <= 0 && vf > -K.rev * vmaxK) F = thr * Math.min(fMax * 0.7, pw / Math.max(Math.abs(vf), 1.5));
    const rest = (K.crr * (mud ? 2.5 : 1) + (Math.abs(thr) < 0.1 && v.gear !== 0 ? 0.035 * v.rpm : 0)) * m * 9.8 + 0.6 * K.cda * vf * vf;   // качение + торможение двигателем + воздух
    F -= Math.sign(vf) * Math.min(rest, Math.abs(vf) * m / dt);
  }
  F -= Math.sin(v.pitch) * m * 9.8 * (swim ? 0 : 1);   // склон
  const vf0 = vf; vf += F / m * dt;
  if (!swim && Math.abs(thr) < 0.1 && Math.abs(vf) < 0.35 && Math.abs(v.pitch) < 0.5) vf = 0;   // стояночный тормоз
  // --- боковое скольжение: шины гасят снос с ограниченной силой
  const latMax = gG * dt * (swim ? 1.5 : 1);
  vl -= clamp(vl, -latMax, latMax);
  const slip = Math.abs(vl);
  if (slip > 0.6 && !swim) vf -= Math.sign(vf) * Math.min(Math.abs(vf), slip * 1.2 * dt);   // скольжение тормозит
  v.aL += ((vf - vf0) / Math.max(dt, 1e-3) - v.aL) * Math.min(1, dt * 6);
  v.sp = vf; v.vl = vl;
  const nvx = fx * vf + rx * vl, nvz = fz * vf + rz * vl;
  // --- перемещение со столкновениями (скользим вдоль препятствия, если можно)
  const ox = v.pos.x, oz = v.pos.z, nx = ox + nvx * dt, nz = oz + nvz * dt;
  if (Math.abs(nvx) + Math.abs(nvz) > 0.01 || Math.abs(v.yr) > 0.001) {
    const bl = vehBlocked(v, nx, nz, ny);
    if (!bl) { v.yaw = ny; v.pos.x = nx; v.pos.z = nz; v.vel.set(nvx, 0, nvz); }
    else if (vehBlocked(v, ox, oz, v.yaw)) { v.yaw = ny; v.pos.x = nx; v.pos.z = nz; v.vel.set(nvx, 0, nvz); }   // уже застрял — даём выбраться
    else {
      const sx = !vehBlocked(v, nx, oz, v.yaw), sz = !sx && !vehBlocked(v, ox, nz, v.yaw);
      const sp0 = Math.hypot(nvx, nvz);
      if (sx) { v.pos.x = nx; v.vel.set(nvx * 0.85, 0, -nvz * 0.1); } else if (sz) { v.pos.z = nz; v.vel.set(-nvx * 0.1, 0, nvz * 0.85); } else v.vel.set(-nvx * 0.2, 0, -nvz * 0.2);
      const imp = sp0 - Math.hypot(v.vel.x, v.vel.z);
      if (imp > 4 && bl !== 'edge') { vehDamage(v, (imp - 4) * (K.mass > 10000 ? 5 : 10), '', null); clank(v.pos); if (imp > 9) S0.whl = Math.max(0, S0.whl - 0.1); if (B.veh && B.veh.v === v) { SHAKE.a += Math.min(0.1, imp * 0.007); B.dmgA = Math.max(B.dmgA, Math.min(0.35, imp * 0.02)); } }
      v.yr = 0; const f2 = -Math.sin(v.yaw), z2 = -Math.cos(v.yaw); v.sp = v.vel.x * f2 + v.vel.z * z2; if (Math.abs(v.sp) < 0.3) { v.sp = 0; v.vel.set(0, 0, 0); }
    }
  } else v.vel.set(0, 0, 0);
  // --- подвеска: разгон — корма приседает, торможение — нос клюёт, поворот — крен наружу
  const aLat = -v.sp * v.yr, Su = v.sus;
  const tP = clamp(v.aL * K.pitchK, -0.07, 0.06), tR = clamp(aLat * K.rollK, -0.09, 0.09);
  Su.pv += ((tP - Su.p) * 70 - Su.pv * 9) * dt; Su.p += Su.pv * dt;
  Su.rv += ((tR - Su.r) * 55 - Su.rv * 7) * dt; Su.r += Su.rv * dt;
  const rough = Math.min(1, Math.abs(v.sp) / 12) * (swim ? 0 : 0.006);
  if (rough) { Su.p += (SS.vnoise(B.t * 9, v.pos.x) - 0.5) * rough; Su.r += (SS.vnoise(B.t * 8, v.pos.z) - 0.5) * rough; }
  const pP = v.pitch, pY = v.yaw;
  vehGround(v, dt * 8);
  v.dPitch = v.pitch - pP; v.dYaw = angDiff(v.yaw, pY);
  for (const w of v.wheels) w.rot -= v.sp * dt / K.wr;
  if (Math.abs(v.sp) > 0.02 || Math.abs(v.steer) > 0.01 || B.veh && B.veh.v === v) vehWheels(v, false);
  if (Math.abs(v.sp) > 2.5) vehRunOver(v);
  // пыль из-под колёс, брызги, занос
  if (!swim && !wet && (Math.abs(v.sp) > 6 || slip > 1.5) && (v.smT -= dt) <= 0) { v.smT = slip > 1.5 ? 0.06 : 0.12; const bx = v.pos.x + Math.sin(v.yaw) * K.len * 0.45, bz = v.pos.z + Math.cos(v.yaw) * K.len * 0.45; SS.fxPuff(_v.set(bx, v.pos.y + 0.3, bz), 0x9a8a68, 0.6, 2.4 + slip * 0.5, 1.6, _v2.set(gauss(), 0.6, gauss()), 0.45, 0, 0, 0); }
  if (wet && Math.abs(v.sp) > 0.8 && (v.wsT = (v.wsT || 0) - dt) <= 0) { v.wsT = 0.25; SS.fxPuff(_v.set(v.pos.x - Math.sin(v.yaw) * K.len * 0.5, -1.2, v.pos.z - Math.cos(v.yaw) * K.len * 0.5), 0xcfd8dc, 0.5, 1.8, 0.9, _v2.set(gauss(), 1.2, gauss()), 0.5, 0, 0, 0); }
  if (slip > 2.5 && B.veh && B.veh.v === v && (v.skT = (v.skT || 0) - dt) <= 0) { v.skT = 0.5; SS.sfx('rustle', 0.35, 0.2); }
}
// наезд: сбивает бойцов на пути (своих тоже — водите аккуратно)
function vehRunOver(v) {
  const K = v.K, hl = K.len / 2 + 0.5, hw = K.wid / 2 + 0.3, c = Math.cos(v.yaw), s = Math.sin(v.yaw), byPl = B.veh && B.veh.v === v && B.veh.seat === 'drive';
  const loc = (p) => { const dx = p.x - v.pos.x, dz = p.z - v.pos.z; return [dx * c - dz * s, dx * s + dz * c]; };
  for (const u of units) {
    if (!u.alive || u.veh || Math.abs(u.pos.x - v.pos.x) > 6 || Math.abs(u.pos.z - v.pos.z) > 6) continue;
    if (PITS.length && SS.pitAt(u.pos.x, u.pos.z)) { u.crouchT = 1; u.supp = Math.max(u.supp, 3); continue; }   // машина проходит над окопом
    const [lx, lz] = loc(u.pos); if (Math.abs(lx) > hw || Math.abs(lz) > hl || (u.runT || 0) > B.t) continue;
    u.runT = B.t + 0.8; hurtHuman(u, 25 + Math.abs(v.sp) * 9, byPl ? 'player' : '', new V3(-Math.sin(v.yaw), 0.4, -Math.cos(v.yaw)), true);
  }
  if (PL.alive && !B.veh && (PL.runT || 0) < B.t && !(PITS.length && SS.pitAt(P.x, P.z) && P.stance > 0)) { const [lx, lz] = loc(PL.pos); if (Math.abs(lx) < hw && Math.abs(lz) < hl) { PL.runT = B.t + 0.8; hurtPlayer(20 + Math.abs(v.sp) * 8, v.pos); } }
}
// пешком сквозь корпус не пройти: выталкиваем игрока и бойцов
function vehPush(p, r) {
  for (const v of VEH) {
    if (flying(v)) continue;
    if (Math.abs(v.pos.x - p.x) > 6 || Math.abs(v.pos.z - p.z) > 6) continue;
    const b = v.boxes[0], dx = p.x - v.pos.x, dz = p.z - v.pos.z, lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z;
    const px = b.mx[0] + r - Math.abs(lx), pz = (lz > 0 ? b.mx[2] : -b.mn[2]) + r - Math.abs(lz);
    if (px <= 0 || pz <= 0) continue;
    if (px < pz) { const k = px * Math.sign(lx || 1); p.x += b.u.x * k; p.z += b.u.z * k; } else { const k = pz * Math.sign(lz || 1); p.x += b.n.x * k; p.z += b.n.z * k; }
  }
}
// пересечение отрезка с корпусами (skip — своя машина стрелка)
function vehSeg(p0, p1, skip) {
  let best = null;
  for (const v of VEH) {
    if (v === skip) continue;
    const r = v.K.len * 0.6 + 1;
    if ((p0.x - v.pos.x > r && p1.x - v.pos.x > r) || (p0.x - v.pos.x < -r && p1.x - v.pos.x < -r) || (p0.z - v.pos.z > r && p1.z - v.pos.z > r) || (p0.z - v.pos.z < -r && p1.z - v.pos.z < -r)) continue;
    v.boxes.forEach((b, bi) => { const t = segBox(b, p0, p1); if (t != null && (!best || t < best.t)) best = { t, v, bi }; });
  }
  return best;
}
/* --- броня по зонам --- */
// какая грань корпуса ближе к точке попадания: лоб / борт / корма / крыша; по башне — 'tur'
function vehZone(v, pt, bi) {
  if (bi === 1) return v.K.air ? 'r' : 'tur';
  const b = v.boxes[0], dx = pt.x - v.pos.x, dz = pt.z - v.pos.z, lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z, ly = pt.y - v.pos.y;
  if (v.K.open && ly > b.mx[1] - 0.15 && Math.hypot(lx, lz - v.K.turZ) < 0.7) return 'tur';
  const df = lz - b.mn[2], dr = b.mx[2] - lz, ds = Math.min(lx - b.mn[0], b.mx[0] - lx), dtp = b.mx[1] - ly;
  const m = Math.min(df, dr, ds, dtp);
  return m === dtp ? 't' : m === df ? 'f' : m === dr ? 'r' : 's';
}
// с какой стороны машину видно из точки p (для гранатомётчиков: ищут борт)
function vehFaceFrom(v, p) {
  const dx = p.x - v.pos.x, dz = p.z - v.pos.z, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  const lf = dx * fx + dz * fz, ls = Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw));
  return Math.abs(lf) > ls * 1.2 ? (lf > 0 ? 'f' : 'r') : 's';
}
const flying = (v) => !!(v && v.K && v.K.air && !v.land);
const plFly = () => !!(B.veh && flying(B.veh.v));
const VZA = { f: 'лоб', s: 'борт', r: 'корму', t: 'крышу', tur: 'башню' };
const VZN = { f: 'лоб', s: 'борт', r: 'корма', t: 'крыша', tur: 'башня' };
// урон сидящим внутри: осколки брони и заброневое действие
function vehSpall(v, chance, dmg, by, owner, zone) {
  const list = [v.crew.drive, v.crew.gun, ...v.pass];
  for (const u of list) {
    if (!u || !u.alive) continue;
    let ch = chance; if (zone === 'f' && u === v.crew.drive) ch *= 1.8; if (zone === 'tur' && u === v.crew.gun) ch *= 2; if (zone === 's' && u.seat === 'pass') ch *= 1.3;
    if (Math.random() > ch) continue;
    const d = dmg * rnd(0.5, 1.2);
    if (u === PL) { hurtPlayer(d, v.pos); continue; }
    hurtHuman(u, d, by, new V3(gauss(), 0.6, gauss()).normalize(), true);
  }
}
function sysHit(v, zone, k) {
  const S0 = v.sys, K = v.K;
  if (K.air && zone === 'r') S0.whl = Math.max(0, S0.whl - k * 0.7);   // хвостовая балка — рулевой винт
  else if (zone === K.eng) S0.eng = Math.max(0, S0.eng - k);
  else if (zone === 'tur') S0.tur = Math.max(0, S0.tur - k);
  else if (zone === 's') S0.whl = Math.max(0, S0.whl - k * 0.6);
  else if (zone === 't') { if (Math.random() < 0.5) S0.eng = Math.max(0, S0.eng - k * 0.5); else S0.tur = Math.max(0, S0.tur - k * 0.5); }
  if (B.veh && B.veh.v === v) vehHudTick();
}
function vehBullet(v, b, pt, bi) {
  const sp = b.v.length(), E = 0.5 * b.rf.g / 1000 * sp * sp;
  SS.killBullet(b, pt, false);
  sparks(pt, 3, 0.22); if (pt.distanceTo(camera.position) < 60) clank(pt);
  if (!v.alive) return;
  const zone = vehZone(v, pt, bi), thr = v.K.arm[zone], pen = E > thr;
  const dmg = pen ? (v.K.air ? Math.min(110, (E - thr) / 750) : (E - thr) / 450) : v.K.air && E > 700 ? E / 900 : 0;   // вертолёт: обшивку и агрегаты понемногу портит и стрелковое
  // по колёсам: шины рвутся и от обычных пуль
  if (!v.K.air && zone === 's' && pt.y - v.pos.y < 1.0 && E > 1000 && Math.random() < 0.35) v.sys.whl = Math.max(0, v.sys.whl - (E > 10000 ? 0.06 : 0.025));
  if (b.player) { HM.t = 0.2; HM.kind = pen ? 'pen' : 'ric'; }
  const own = b.owner || (b.player ? PL : null);
  if (pen) {
    if (Math.random() < 0.3) sysHit(v, zone, dmg / 220);
    if (Math.random() < 0.25) vehSpall(v, 0.25, Math.min(70, dmg * 1.3), b.player ? 'player' : '', own, zone);
  }
  if (v.K.air && dmg > 20 && B.veh && B.veh.v === v && B.t > (v.hmT || 0)) { v.hmT = B.t + 4; feed(E > 60000 ? 'По нам бьёт пушка! Уходите!' : 'По нам бьёт крупнокалиберный пулемёт! Уходите!', 'bad'); }
  vehDamage(v, dmg, b.player ? 'player' : '', own);
  if (b.owner && b.owner.alive) for (const s in v.crew) { const u = v.crew[s]; if (u && u !== PL && u.alive) know(u, b.owner, 0.5); }
}
function vehDamage(v, dmg, by, owner) {
  if (!v.alive || !(dmg > 0)) return;
  if (B.match && owner && owner.team === v.team) return;      // в матчах по своей технике урона нет
  v.hp -= dmg; v.hitT = B.t;
  if (B.veh && B.veh.v === v) { SHAKE.a += Math.min(0.05, dmg / 500); if (dmg > 30) B.dmgA = Math.max(B.dmgA, Math.min(0.4, dmg / 600)); }
  if (v.hp <= 0) vehDestroy(v, by, owner);
}
function vehBlast(pt, power, opts) {
  for (const v of VEH) {
    if (!v.alive) continue;
    const dx = pt.x - v.pos.x, dz = pt.z - v.pos.z; if (dx * dx + dz * dz > 400) continue;
    const K = v.K, b = v.boxes[0], lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z, ly = pt.y - v.pos.y;
    const ex = Math.max(b.mn[0] - lx, 0, lx - b.mx[0]), ey = Math.max(b.mn[1] - ly, 0, ly - b.mx[1]), ez = Math.max(b.mn[2] - lz, 0, lz - b.mx[2]), d = Math.hypot(ex, ey, ez);
    const own = opts.owner, by = opts.by;
    // ГШ-30: бронебойно-фугасный снаряд — около 90 единиц с попадания, рядом с машиной — осколки по ходовой
    if (opts.weap === 'gsh30') {
      if (opts.veh === v) { const zone = vehZone(v, pt, 0); if (Math.random() < 0.3) sysHit(v, zone, 0.12); if (by === 'player') { HM.t = 0.2; HM.kind = 'pen'; } vehDamage(v, 90 * (zone === 'f' ? 0.7 : zone === 't' || zone === 'r' ? 1.15 : 1) * rnd(0.8, 1.2), by, own); }
      else if (d < 3) vehDamage(v, 26 * (1 - d / 3), by, own);
      continue;
    }
    if (opts.veh === v && opts.weap !== 'grenade') {
      // прямое попадание кумулятивной гранаты: пробитие почти любой грани; лоб держит лучше, корма и борт — хуже
      const zone = vehZone(v, pt, ly > b.mx[1] - 0.05 && v.boxes[1] ? 1 : 0), k = K.rpg[zone];
      const fpv = opts.weap === 'fpv', dmg = opts.weap === 'fpvh' ? 420 * k * (opts.kd || 1) : fpv ? 1100 * Math.max(k, zone === 'tur' ? 1.05 : 0) * rnd(0.88, 1.12) * (opts.kd || 1) : 430 * power * k;
      if (B.match && own && own.team === v.team) continue;
      sysHit(v, zone, 0.45 + Math.random() * 0.35);
      vehSpall(v, K.air ? 0.25 : K.mass > 10000 ? 0.4 : 0.7, K.air ? 45 : K.mass > 10000 ? 70 : 110, by, own, zone);
      if (by === 'player') feed('Попадание в ' + VZA[zone] + ' — ' + v.K.name + (k < 0.8 ? ' (лоб держит)' : k > 1.1 ? ' — уязвимое место!' : ''), 'me');
      if (B.veh && B.veh.v === v) { feed('Попадание в ' + VZA[zone] + '!', 'bad'); const AC = SS.getAC(), R = AC && SS.SND.pick('metal'); if (R) SS.playBuf(R.b, AC.currentTime, 1.1, 0.75 + Math.random() * 0.2, null, 0.2, { off: R.off, bus: SS.getGun(), gun: true }); if (v.K.air && VO()) VO().radio('helidmg', { cd: 15, gap: 1 }); }
      vehDamage(v, dmg, by, own);
      vehReact(v);
      if (v.alive && v.hp < K.hp * (fpv ? 0.45 : 0.3) && Math.random() < (fpv ? 0.75 : 0.45) && !v.fire) { v.fire = B.t; if (B.veh && B.veh.v === v) feed('ПОЖАР в машине! Покиньте её!', 'bad'); }
      continue;
    }
    let dmg = d < 0.6 ? 380 * power : 150 * power * Math.max(0, 1 - d / 7);
    if (opts.weap === 'nar') dmg = Math.max(dmg * K.nearK, 260 * Math.max(0, 1 - d / 6)); else dmg *= K.nearK;   // С-8: близкий разрыв тоже калечит машину
    if (opts.weap === 'grenade' || opts.weap === 'fpv') dmg *= K.grenK;
    if (dmg > 40 && d < 2 && ly < 1.1 && !K.air) v.sys.whl = Math.max(0, v.sys.whl - dmg / 900);
    vehDamage(v, dmg, by, own);
  }
}
// система 902В «Туча»: залп из 3 дымовых гранат по направлению башни, завеса через ~1 с в 30 м
const VSQ = [];
function vehSmoke(v) {
  if (!v.alive || !(v.smk > 0) || B.t - (v.smkT || -99) < 4) return false;
  v.smkT = B.t; const n = Math.min(3, v.smk); v.smk -= n;
  let ty = v.yaw + v.tur.rotation.y; const inc = rockets.find((q) => q.atgm && q.atgm.tgt === v); if (inc) ty = faceYaw(inc.p.x - v.pos.x, inc.p.z - v.pos.z);   // завеса — в сторону летящей ракеты
  const mz = v.tur.localToWorld(new V3(0, 0.3, 0.4));
  for (let i = 0; i < n; i++) {
    const a = ty + (i - (n - 1) / 2) * 0.42 + gauss() * 0.04, d = rnd(27, 33);
    const x = v.pos.x - Math.sin(a) * d, z = v.pos.z - Math.cos(a) * d;
    VSQ.push({ t: B.t + 0.9 + i * 0.12, p: new V3(x, terrainG(x, z), z) });
  }
  flashFX(mz, true); sparks(mz, 0, 0.25);
  const AC = SS.getAC(), dd = mz.distanceTo(camera.position);
  if (AC && dd < 500) for (let i = 0; i < n; i++) { const t = AC.currentTime + dd / 343 + i * 0.12, g = clamp(25 / (dd + 25), 0.05, 0.6); SS.noiseHit(t, 0.18, 'lowpass', 500, g); SS.tone(t, 95, 0.12, g * 0.5, 'sine', 50); }
  if (B.veh && B.veh.v === v) feed('«Туча»: дымовая завеса! (осталось ' + v.smk + ')', 'me');
  else if (v.team === B.side && v.pos.distanceTo(PL.pos) < 300) feed(v.K.name + ' ставит дымовую завесу', 'me');
  return true;
}
function vsqTick() { for (const v of VEH) if (v.smkAt && B.t > v.smkAt) { v.smkAt = 0; vehSmoke(v); } for (let i = VSQ.length - 1; i >= 0; i--) if (B.t >= VSQ[i].t) { if (B.active) makeSmoke(VSQ[i].p, rnd(9, 12), rnd(50, 65), 9); VSQ.splice(i, 1); } }
// ИИ-экипаж после попадания: дым и задний ход из сектора огня
function vehReact(v) {
  if (!v.alive || (B.veh && B.veh.v === v && B.veh.seat === 'drive')) return;
  const ai = v.crew.drive && v.crew.drive !== PL && v.crew.drive.alive;
  if ((ai || v.crew.gun) && v.smk > 0 && Math.random() < 0.85) vehSmoke(v);
  if (ai && v.ai && !(B.veh && B.veh.v === v && B.t - (B.veh.cmdT || -99) < 3)) { v.ai.rev = rnd(2.5, 3.5); v.ai.revS = Math.random() < 0.5 ? -0.4 : 0.4; }
}
function vehDestroy(v, by, owner) {
  v.alive = false; v.hp = 0; v.sp = 0; v.vel.set(0, 0, 0); v.deadT = B.t; v.respT = B.t + v.K.respawn;
  const c = new V3(v.pos.x, v.pos.y + 1.2, v.pos.z), inAir = flying(v);
  const inside = B.veh && B.veh.v === v;
  for (const u of [v.crew.drive, v.crew.gun, ...v.pass]) if (u && u !== PL && u.alive) {
    // кто-то успевает выскочить раненым
    vehDrop(v, u, Math.random() * 6);
    if (Math.random() < (v.pass.indexOf(u) >= 0 ? 0.55 : 0.3)) hurtHuman(u, rnd(30, 70), by, new V3(gauss(), 1, gauss()).normalize(), true); else hurtHuman(u, 500, by, new V3(gauss(), 1, gauss()).normalize(), true);
  }
  v.pass.length = 0; v.crew.drive = null; v.crew.gun = null;
  if (inside) { vehExit(true); hurtPlayer(v.K.mass > 10000 ? 150 : 120, c); }
  explode(c, v.K.mass > 10000 ? 2.0 : 1.5, { by, owner, ground: !inAir });
  if (v.K.air) heliDead(v);
  v.g.traverse((m) => { if (m.isMesh) m.material = wreckMat; });
  if (v.tur && !v.K.air) { v.tur.rotation.z = 0.25; v.tur.position.y += 0.18; v.tur.rotation.y += gauss() * 0.6; }
  if (fires.length < 14 && !inAir) fires.push({ pos: c.clone(), t: 45, acc: 0 });
  const mine = v.team === B.side;
  feed((mine ? 'Наш ' : 'Вражеский ') + v.K.name + ' уничтожен' + (by === 'player' ? ' — ваша работа!' : ''), mine ? 'bad' : 'me');
  if (by === 'player' && !mine) { if (B.match) xpGain(v.K.mass > 10000 || v.K.air ? 150 : 80, 'Техника'); HM.t = 0.45; HM.kind = 'kill'; }
}
function vehRemove(v) { scene.remove(v.g); const i = VEH.indexOf(v); if (i >= 0) VEH.splice(i, 1); if (B.veh && B.veh.v === v) vehExit(true); for (const u of v.pass.concat([v.crew.drive, v.crew.gun])) if (u && u !== PL) { u.veh = null; u.seat = null; if (u.alive && u.cls === 'crew') removeUnit(u); else if (u.alive) vehDrop(v, u, 0); } v.pass.length = 0; }
function vehClear() { B.heliT = null; if (B.veh) vehExit(true); for (const v of VEH.slice()) vehRemove(v); VEH.length = 0; engStop(); }
/* --- экипаж и десант --- */
function vehCrewAdd(v, seat) {
  const p = seatPos(v, seat, new V3()), u = makeUnit(v.team, 'crew', p, v.yaw);
  u.veh = v; u.seat = seat; u.wp = v.wp; u.mag = 150; u.kits = 0; u.gren = 0; u.smokes = 0; u.nvg = true; u.state = 'veh'; u.name = seat === 'drive' ? 'мехвод' : 'наводчик';
  v.crew[seat] = u; return u;
}
function vehCrewSync(v) {
  const p = _v3;
  for (const s in v.crew) {
    const u = v.crew[s]; if (!u || u === PL) continue;
    if (!u.alive) { v.crew[s] = null; vehDrop(v, u, 0); continue; }
    seatPos(v, s, p); u.pos.copy(p); u.vel.copy(v.vel); u.mv = 0;
    if (s === 'gun' && v.K.open) { u.crouchT = 0; u.crouch = 0; } else u.crouchT = 1;
    if (s !== 'gun') { u.yaw = v.yaw; u.aimYaw = v.yaw; }
  }
  // убитый наводчик — его место занимает десантник
  if (!v.crew.gun && v.pass.length && v.alive) { const u = v.pass.shift(); v.crew.gun = u; u.seat = 'gun'; }
  for (let i = v.pass.length - 1; i >= 0; i--) { const u = v.pass[i]; if (!u.alive) { v.pass.splice(i, 1); vehDrop(v, u, i); continue; } seatPos(v, 'pass', p); u.pos.copy(p); u.vel.copy(v.vel); u.crouchT = 1; u.mv = 0; }
}
// высадить бойца рядом с машиной: через боковые двери, по очереди на обе стороны
function vehDoor(v, i, out) {
  const K = v.K, s = i % 2 ? 1 : -1, z = K.doorZ[(i >> 1) % K.doorZ.length] + ((i >> 1) >= K.doorZ.length ? 1.2 : 0), r = K.wid / 2 + 0.75, c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
  return out.set(v.pos.x + s * r * c + z * sn, 0, v.pos.z - s * r * sn + z * c);
}
const solidAt = (x, z, m) => SOLID.some((q) => { const a = (x - q.c.x) * q.u.x + (z - q.c.z) * q.u.z, b2 = (x - q.c.x) * q.n.x + (z - q.c.z) * q.n.z; return Math.abs(a) < q.hx + m && Math.abs(b2) < q.hz + m; });
function vehDrop(v, u, i) {
  u.veh = null; u.seat = null; u.toVeh = null; u.vehWait = null;
  const p = vehDoor(v, i | 0, _v3); if (solidAt(p.x, p.z, 0.4)) vehDoor(v, (i | 0) + 1, p);
  u.pos.set(p.x, terrainH(p.x, p.z), p.z); u.vel.set(0, 0, 0); u.state = 'pos'; u.dest = null; u.crouchT = 0.6;
}
// спешиться: выходят и сразу расходятся в стороны, к укрытиям
function vehDismount(v, u, i) {
  vehDrop(v, u, i);
  const s = i % 2 ? 1 : -1, c = Math.cos(v.yaw), sn = Math.sin(v.yaw), r = 5 + (i >> 1) * 2.5, bz = 2 + (i >> 1) * 1.5;
  const tp = new V3(u.pos.x + s * r * c + bz * sn, 0, u.pos.z - s * r * sn + bz * c);
  const sp = nearCover({ pos: tp, team: u.team, alive: true }, 14);
  if (sp) sendTo(u, sp, i * 0.25, null, true); else sendTo(u, null, i * 0.25, tp, true);
  u.orderT = B.t + 3; u.run = true; u.protT = Math.max(u.protT || 0, B.t + 1);
}
function vehBoard(v, u, seat) {
  if (!v.alive || u.veh) return false;
  if (!seat || seat === 'pass') { if (v.pass.length >= v.K.cap) return false; seat = 'pass'; }
  else if (v.crew[seat]) { if (v.pass.length >= v.K.cap) return false; seat = 'pass'; }
  if (u.spot) { u.spot.used = null; u.spot = null; }
  u.toVeh = null; u.veh = v; u.seat = seat; u.state = 'veh'; u.dest = null; u.prone = false; u.target = null;
  if (seat === 'pass') v.pass.push(u); else v.crew[seat] = u;
  return true;
}
// боец бежит к машине и садится, когда добежал (если машина не уехала)
function vehBoardReq(u, v, seat) {
  if (!u.alive || u.down || u.veh || u.carry || u.nest || u.mortar || u.patient) return;
  u.toVeh = v; u.vehWait = seat || 'pass'; u.boardT = B.t + 30;
  const d = vehDoor(v, (u.id & 3), new V3()); sendTo(u, null, 0, d, true); u.orderT = B.t + 30; u.run = true;
}
function vehArrive(u) {
  const v = u.toVeh;
  if (!v.alive || B.t > u.boardT || (v.pass.length >= v.K.cap && (u.vehWait === 'pass' || v.crew[u.vehWait]))) { u.toVeh = null; u.orderT = 0; return false; }
  const b = v.boxes[0], dx = u.pos.x - v.pos.x, dz = u.pos.z - v.pos.z, lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z;
  const near = Math.max(Math.abs(lx) - b.mx[0], lz - b.mx[2], b.mn[2] - lz) < 1.3;
  if (near && Math.abs(v.sp) < 2) { vehBoard(v, u, u.vehWait); return true; }
  if (u.state !== 'move' || (B.t > (u.bdT || 0) && Math.abs(v.sp) > 0.5)) { u.bdT = B.t + 1.5; const d = vehDoor(v, (u.id & 3), new V3()); sendTo(u, null, 0, d, true); u.orderT = B.t + 30; u.run = true; }
  return false;
}
// стрелок в башне: КПВТ по технике и дальним целям, ПКТ — по пехоте поближе
function vehCrew(u, dt) {
  const v = u.veh; u.mv = 0;
  if (!v || !v.alive || u.seat !== 'gun' || u.blindT > B.t) return;
  const T = u.team, K = v.K;
  if (v.relT > 0) { v.relT -= dt; if (v.relT <= 0) { const w = v.gunW; v.mag[w] = Math.min(W_(w).mag, v.am[w]); } return; }
  let t = u.target && (u.target.isPlayer ? PL.alive : u.target.alive) ? u.target : null;
  if (!t || B.t > (u.retgT || 0)) {
    u.retgT = B.t + 0.8;
    // вплотную к машине пехоту замечают сразу (перископы, командир, десант)
    for (const e of units) if (e.team !== u.team && e.alive && !e.down && !e.veh && Math.abs(e.pos.x - u.pos.x) < 70 && Math.abs(e.pos.z - u.pos.z) < 70 && e.pos.distanceTo(u.pos) < 70 && visibleNow(u, e)) know(u, e, 1.2);
    if (PL.alive && PL.team !== u.team && !B.veh && PL.pos.distanceTo(u.pos) < 70 && visibleNow(u, PL)) know(u, PL, 1.2);
    t = u.target = pickTarget(u, null) || t;
  }   // часто перевыбираем: ближняя угроза важнее дальней
  // машина на стоянке без водителя: наводчик только обороняет её вблизи, а не ведёт бой со стоянки
  const parked = !v.crew.drive && !v.campV && !B.match && !(B.veh && B.veh.v === v) && !flying(v);
  if (parked && !(t && (t.isPlayer ? PL.pos : t.pos).distanceTo(v.pos) < (K.air ? 70 : 180))) { t = null; u.supAt = null; }
  v.g.updateMatrixWorld(true);
  const org = v.tur.getWorldPosition(_v2).clone(); org.y += 0.3;
  let aimP = null, tv = null;
  if (t && (t.isPlayer ? PL.pos : t.pos).distanceTo(v.pos) < 1000 && visibleNow(u, t)) { aimP = aimPointOf(t, 'torso', new V3()); tv = t.veh || (t.isPlayer && B.veh ? B.veh.v : null); }
  else if (!parked && Math.random() < 0.02) { const dg = tgtFor(T, v.pos, 30, 800); if (dg) u.supAt = dg.pos.clone().add(_v3.set(gauss() * 4, 1.2, gauss() * 4)); }
  if (!aimP && u.supAt && B.t - (u.supT || 0) < 6) aimP = u.supAt; else if (!aimP && u.supAt) { u.supT = B.t; if (Math.random() < 0.3) u.supAt = null; }
  const jam = v.sys.tur < 0.2;
  if (!aimP) { if (!jam) v.tur.rotation.y += angDiff(Math.sin(u.scan += dt * 0.3) * 1.5, v.tur.rotation.y) * dt * 1.2; v.gunPiv.rotation.x = lerp(v.gunPiv.rotation.x, 0.02, dt * 2); u.yaw = u.aimYaw = v.yaw + v.tur.rotation.y; return; }
  const D = org.distanceTo(aimP);
  // выбор пулемёта
  if (K.wpn.length > 1) { const want = tv || D > 650 || v.am[K.wpn[1]] <= 0 ? K.wpn[0] : K.wpn[1]; if (want !== v.gunW && v.am[want] > 0) { v.gunW = want; v.wp = W_(want); u.cool = Math.max(u.cool, 0.6); } }
  // ПТУР по технике: 80–3500 м, одна ракета в полёте, перезарядка пусковой
  if (K.atgm && tv && tv.alive && v.atgm > 0 && D > 80 && D < 3500 && B.t > (v.atgmT || 0) && !rockets.some((r) => r.atgm && r.atgm.v === v) && Math.abs(angDiff(faceYaw(aimP.x - org.x, aimP.z - org.z), v.yaw + v.tur.rotation.y)) < 0.15) { launchAtgm(v, false, tv); return; }
  if (v.am[v.gunW] <= 0) return;
  const wy = angDiff(faceYaw(aimP.x - org.x, aimP.z - org.z), v.yaw), wp = Math.atan2(aimP.y - org.y, Math.hypot(aimP.x - org.x, aimP.z - org.z)) - (K.air ? vehGunPitchBase(v) : v.pitch);
  if (!jam) v.tur.rotation.y += clamp(angDiff(wy, v.tur.rotation.y), -K.trav * dt, K.trav * dt);
  v.gunPiv.rotation.x = lerp(v.gunPiv.rotation.x, clamp(wp + SS.stdElev(v.wp, D), K.elev[0], K.elev[1]), Math.min(1, dt * 3));
  u.yaw = u.aimYaw = v.yaw + v.tur.rotation.y;
  if (Math.abs(angDiff(wy, v.tur.rotation.y)) > 0.06 || u.cool > 0) return;
  if (u.burst <= 0) u.burst = Math.round(v.gunW === 'kpvt' ? rnd(4, 9) : v.gunW === '2a42' ? rnd(3, 6) : rnd(8, 16));
  v.g.updateMatrixWorld(true);
  const muz = v.muz.getWorldPosition(new V3()), dir = new V3(0, 0, -1).applyQuaternion(v.gunPiv.getWorldQuaternion(_q));
  const spr = 0.0018 * (1 + D / 850) + 0.003 * Math.abs(v.sp) / 10 * (1 - (K.stab || 0)) + Math.abs(v.sus.pv) * 0.012 * (1 - (K.stab || 0));
  dir.x += gauss() * spr; dir.y += gauss() * spr; dir.normalize();
  SS.spawnBullet({ team: T, rf: v.wp, origin: muz, dir, mv: v.wp.mv, tracer: S.tracers && (v.gunW !== 'pkt' || u.burst % 3 === 0) ? 0xff5a26 : 0, owner: u, dt: 0.003 });
  if (B.op) opLoud(v.pos);
  flashFX(muz, true); u.firedT = B.t; SS.sndShotFar(muz.distanceTo(camera.position), true, false, muz);
  u.burst--; u.cool = u.burst > 0 ? 60 / v.wp.rpm : rnd(0.7, 1.4);
  v.am[v.gunW]--; if (--v.mag[v.gunW] <= 0) { v.relT = v.wp.rel || 7; u.burst = 0; }
}
/* --- водитель ИИ --- */
// куда ехать: 'ride' — к рубежу спешивания (~150 м до точки), 'support' — огневая поддержка (~95 м), 'rtb' — на базу, 'wait' — стоять
// рубеж спешивания: за складкой, откуда точку и подступы за ней не видно; гребней избегаем
function rideSpot(v, tgt, nx, nz) {
  if (v.rsT === tgt && v.rsP) return v.rsP;
  let best = null, bs = 1e9; const e = new V3(tgt.x, terrainG(tgt.x, tgt.z) + 2, tgt.z), far = new V3(tgt.x - nx * 220, 0, tgt.z - nz * 220); far.y = terrainG(far.x, far.z) + 2.5;
  for (let a = -5; a <= 5; a++) for (const R of [130, 165, 200, 240]) {
    const an = a * 0.16, c = Math.cos(an), s = Math.sin(an), p = new V3(tgt.x + (nx * c - nz * s) * R, 0, tgt.z + (nx * s + nz * c) * R); clampArena(p, 10); p.y = terrainG(p.x, p.z);
    if (Math.abs(p.z - SS.riverZ(p.x)) < 16 || covers.some((k) => Math.abs(k.c.x - p.x) < 9 && Math.abs(k.c.z - p.z) < 9)) continue;
    const q = p.clone(); q.y += 2.4; const sc = (los(q, e, v, null) ? 60 : 0) + (los(q, far, v, null) ? 60 : 0) + R * 0.25 + Math.abs(a) * 6 + (p.y - e.y) * 1.2 + Math.random() * 12;
    if (sc < bs) { bs = sc; best = p; }
  }
  v.rsT = tgt; v.rsP = best; return best;
}
// впереди гребень, за которым машина окажется на виду у точки: десант высаживается на обратном скате
const _cr = [new V3(), new V3(), new V3()];
function crestAhead(v) {
  const t = v.rsT; if (!t || B.t < (v.crT || 0)) return false; v.crT = B.t + 0.4;
  const d = Math.hypot(t.x - v.pos.x, t.z - v.pos.z); if (d > 290 || d < 60) return false;
  const e = _cr[0].set(t.x, terrainG(t.x, t.z) + 2.2, t.z), c = _cr[1].set(v.pos.x, v.pos.y + 2.4, v.pos.z); if (los(c, e, v, null)) return true;   // уже на виду — дальше не ехать
  const k = 38, x = v.pos.x - Math.sin(v.yaw) * k, z = v.pos.z - Math.cos(v.yaw) * k, h = terrainG(x, z);
  return h > v.pos.y + 0.5 && los(_cr[2].set(x, h + 2.4, z), e, v, null);
}
function vehDest(v) {
  if (!ADVM() && v.cmd && B.ammoVeh && B.ammoVeh.v === v) { if (B.t > v.cmd.t) v.cmd = null; else return v.cmd.pos; }
  if (!ADVM()) return v.campV ? campVehDest(v) : null;
  const base = baseV(v.team);
  if (v.mode === 'wait') return null;
  if (v.mode === 'rtb' || v.hp < v.K.hp * 0.35 || v.sys.eng < 0.3) return base;
  if (v.casRet) return base;
  if (v.cas) { const d = v.cas, a = Math.atan2(d.pos.x - v.pos.x, d.pos.z - v.pos.z); return new V3(d.pos.x - Math.sin(a) * 3, terrainG(d.pos.x, d.pos.z), d.pos.z - Math.cos(a) * 3); }
  if (v.cmd) { if (B.t > v.cmd.t) v.cmd = null; else return v.cmd.pos; }
  const tgt = advAttPos(v.team), own = B.pts.find((p) => p.pos === tgt), mine = own && own.own === v.team;
  const dx = base.x - tgt.x, dz = base.z - tgt.z, d = Math.hypot(dx, dz) || 1;
  if (v.mode === 'support' && B.t < (v.supT || 0) && !mine) return null;   // пехота уходит вперёд, машина прикрывает из-за гребня
  const stop = v.mode === 'ride' ? (mine ? 45 : 150) : (mine ? 30 : 95) + (v.kind === 'tigr' ? 25 : 0);
  const lat = v.kind === 'tigr' ? 40 : v.kind === 'bmp' ? -45 : 0;
  if (v.mode === 'ride' && !mine) { const q = rideSpot(v, tgt, dx / d, dz / d); if (q) return q; }
  const p = new V3(tgt.x + dx / d * stop - dz / d * lat, 0, tgt.z + dz / d * stop + dx / d * lat);
  if (B.t < v.ai.offT) { p.x += -dz / d * v.ai.off; p.z += dx / d * v.ai.off; }
  clampArena(p, 8); p.y = terrainG(p.x, p.z);
  return p;
}
function vehGo(v, dest, dt, stopR) {
  const A = v.ai;
  if (A.rev > 0) { A.rev -= dt; vehDrive(v, -1, A.revS, dt); return; }
  if (!dest) { vehDrive(v, v.sp > 0.4 ? -1 : v.sp < -0.4 ? 1 : 0, 0, dt); A.arr = true; return; }   // на месте — тормозим, а не катимся под уклон
  const dx = dest.x - v.pos.x, dz = dest.z - v.pos.z, d = Math.hypot(dx, dz), da = angDiff(faceYaw(dx, dz), v.yaw);
  A.arr = d < (stopR || 8) + 4;
  // скорость под дистанцию: тормозим заранее, на крутом повороте — сбавляем
  const vm = v.vmax || v.K.G[v.K.G.length - 1] * 0.8;
  const want = Math.min(vm * (Math.abs(da) > 1.0 ? 0.3 : Math.abs(da) > 0.5 ? 0.6 : 1), Math.sqrt(2 * v.K.brake * 0.5 * Math.max(0, d - (stopR || 6))));
  let thr = v.sp > want + 1 ? -1 : v.sp < want - 0.5 ? 1 : 0.2; if (d < (stopR || 7) && Math.abs(v.sp) < 1) thr = 0;
  if (Math.abs(da) > 2.2 && d > 15 && v.sp < 2) { A.rev = 1.8; A.revS = da > 0 ? 1 : -1; }   // цель позади — разворот задним ходом
  if (thr > 0.3 && want > 2 && Math.abs(v.sp) < 0.6) { A.stuck += dt; if (A.stuck > 2.2) { A.stuck = 0; A.rev = 2.4; A.revS = Math.random() < 0.5 ? -1 : 1; A.off = (Math.random() - 0.5) * 70; A.offT = B.t + 14; A.t = 0; } }
  else A.stuck = Math.max(0, A.stuck - dt);
  vehDrive(v, thr, clamp(-da * 1.8, -1, 1), dt);
}
function vehAI(v, dt) {
  const A = v.ai; A.t -= dt;
  if (v.opV) { opDrive(v, dt); return; }
  if (A.t <= 0) { A.t = 2; A.dest = vehDest(v); }
  vehGo(v, A.dest, dt, v.mode === 'ride' ? 6 : 8);
}
/* --- мотострелки: отделение ИИ, приписанное к БТР --- */
function motorTick() {
  if (!ADVM() || !B.match || B.match.phase !== 'live') return;
  for (const g of squads) {
    if (!g.motor) continue;
    let v = g.mveh && g.mveh.alive && VEH.indexOf(g.mveh) >= 0 ? g.mveh : null;
    if (!v) { v = VEH.find((q) => q.alive && q.team === g.team && q.slot === 0 && q.crew.drive) || null; g.mveh = v; if (v) { g.ms = 'rtb'; } }
    if (!v) { if (g.ms !== 'fight') { g.ms = 'fight'; g.phase = 'deploy'; } continue; }
    const base = baseV(g.team), atBase = Math.hypot(v.pos.x - base.x, v.pos.z - base.z) < 70, me = g.team === B.side;
    const al = g.members.filter((m) => m.alive && !m.down);
    if (!v.crew.drive || !v.crew.drive.alive || v.crew.drive === PL) { if (g.ms !== 'fight') { for (const u of v.pass.slice()) if (u.squad === g) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, v.pass.length); } g.ms = 'fight'; g.phase = 'deploy'; } continue; }
    if (g.ms === 'load') {
      v.mode = 'wait';
      if (!atBase) { v.mode = 'rtb'; continue; }
      for (const m of al) if (!m.veh && !m.toVeh && m.pos.distanceTo(v.pos) < 150 && v.pass.length + al.filter((q) => q.toVeh === v).length < v.K.cap) vehBoardReq(m, v, 'pass');
      const inV = v.pass.filter((m) => m.squad === g).length, going = al.filter((m) => m.toVeh === v).length;
      if ((inV >= 1 && !going) || (B.t - g.loadT > 45 && inV >= 1) || B.t - g.loadT > 75) {
        g.ms = 'ride'; v.mode = 'ride'; v.ai.t = 0; g.rideT = B.t;
        if (me) feed(g.name + ': по машинам! Выдвигаемся на БТР (' + inV + ' чел.)', 'me');
      }
    } else if (g.ms === 'ride') {
      v.mode = 'ride';
      const contact = [...TK[g.team].values()].some((q) => B.t - q.t < 8 && Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z) < 120);
      const hot = (v.hitT && B.t - v.hitT < 3) || rockets.some((r) => r.atgm && r.atgm.tgt === v) || [...TK[g.team].entries()].some(([e, q]) => B.t - q.t < 8 && e.veh && e.veh.K && e.veh.K.atgm && Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z) < 420);
      if (!g.crest && crestAhead(v)) g.crest = true;
      if ((v.ai.arr && Math.abs(v.sp) < 2) || g.crest || contact || hot || v.hp < v.K.hp * 0.5 || v.fire || v.sys.eng < 0.3 || !v.pass.some((m) => m.squad === g) || B.t - g.rideT > 180) {
        if (Math.abs(v.sp) > 3 && !v.fire && v.hp > v.K.hp * 0.3) { vehDrive(v, -1, 0, 0.1); continue; }   // сначала остановиться
        if ((contact || hot) && v.smk > 0) vehSmoke(v);
        let i = 0; for (const u of v.pass.slice()) if (u.squad === g) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, i++); }
        g.ms = 'fight'; g.crest = false; g.phase = 'deploy'; g.smoked = false; g.dropT = B.t; v.rsT = null; v.supT = B.t + 25; v.mode = 'support'; v.ai.t = 0;
        if (me) feed(g.name + ': к машине! Спешились — ' + (contact || hot ? 'под огнём' : 'на рубеже'), 'me');
      }
    } else if (g.ms === 'fight') {
      v.mode = v.hp < v.K.hp * 0.4 ? 'rtb' : 'support';
      const field = al.filter((m) => !m.veh).length;
      if ((field <= 1 && B.t - (g.dropT || 0) > 40) || v.hp < v.K.hp * 0.4) { g.ms = 'rtb'; v.mode = 'rtb'; v.ai.t = 0; if (me) feed(g.name + ': БТР уходит на базу за пополнением', 'me'); }
    } else if (g.ms === 'rtb') {
      v.mode = 'rtb';
      if (atBase && v.hp > v.K.hp * 0.85) { g.ms = 'load'; g.loadT = B.t; v.mode = 'wait'; }
    }
  }
}
/* --- игрок в машине --- */
function nearVeh() {
  if (!B.active || !PL.alive || PL.downed || PL.robot || B.veh || B.mounted || B.mortarMode || B.drag) return null;
  for (const v of VEH) {
    if (!v.alive || flying(v) || Math.abs(v.pos.x - P.x) > 7 || Math.abs(v.pos.z - P.z) > 7) continue;
    const b = v.boxes[0], dx = P.x - v.pos.x, dz = P.z - v.pos.z, lx = dx * b.u.x + dz * b.u.z, lz = dx * b.n.x + dz * b.n.z;
    if (Math.max(Math.abs(lx) - b.mx[0], lz - b.mx[2], b.mn[2] - lz) < 1.4) return v;
  }
  return null;
}
// патроны техники живут в машине: при посадке — в пулемёт игрока, при выходе — обратно
function vehAmmoIn(v) { v.rem = v.rem || {}; for (const w of v.K.wpn) { const rf = W_(w), t = TUR[w]; t.ammo = Math.max(0, Math.min(v.mag[w] != null ? v.mag[w] : rf.mag, Math.floor(v.am[w]))); const rest = Math.max(0, Math.floor(v.am[w]) - t.ammo); t.mags = Math.floor(rest / rf.mag); v.rem[w] = rest - t.mags * rf.mag; t.reserve = null; } }
function vehAmmoOut(v) { v.rem = v.rem || {}; for (const w of v.K.wpn) { const rf = W_(w), t = TUR[w]; v.mag[w] = t.ammo; v.am[w] = Math.min(AMMO0[w], t.ammo + (t.mags || 0) * rf.mag + (v.rem[w] || 0)); } }
function gunVis(v, on) { v.gunPiv.visible = on; v.tur.userData.m.visible = on; }   // наводчик-игрок: башня и ствол не заслоняют прицел
function plGun(v) { vehAmmoIn(v); SS.selectRifle(WIDX(v.gunW || v.K.wpn[0])); }
function vehEnter(v, seat) {
  if (v.team !== PL.team) { if (Object.values(v.crew).some((u) => u && u !== PL && u.alive) || v.pass.length) { feed('В машине противник', 'bad'); return; } v.team = PL.team; feed('Трофей: ' + v.K.name + ' теперь ваш', 'me'); }
  seat = seat || (v.crew.drive && v.crew.drive.alive ? 'gun' : !v.crew.gun && v.crewed ? 'gun' : 'drive');
  const occ = v.crew[seat];
  if (occ && occ !== PL && occ.alive) { const other = seat === 'gun' ? 'drive' : 'gun'; if (!v.crew[other]) { v.crew[other] = occ; occ.seat = other; } else { occ.seat = 'pass'; v.pass.push(occ); } }
  v.plUsed = true; v.crew[seat] = PL; B.veh = { v, seat, thr: 0, str: 0, vz: 0, enterT: B.t }; DRN.vz = 0; v.idleT = 0; gunVis(v, seat !== 'gun');
  B.prevW = S.rifle; SS.setAim('hip'); P.stance = 0; P.lean = 0;
  if (seat === 'gun') { plGun(v); P.yaw = v.yaw + v.tur.rotation.y; P.pitch = 0; } else { P.yaw = v.yaw; P.pitch = -0.12; }
  v.lastYaw = v.yaw; v.lastP = vehGunPitchBase(v);
  SS.sfx('click', 0.5); SS.sfx('rustle', 0.4, 0.1);
  if (v.K.air) { v.used = true; feed(seat === 'gun' ? 'Вы стрелок ' + v.K.name + '. «ВИД» — кабина/снаружи' : 'Держите «ВВЕРХ» — взлёт. «30 ММ» — выбор оружия, «НАР» — залп, «ВИД» — кабина/снаружи', 'me'); }
  else feed(seat === 'gun' ? 'Вы наводчик ' + v.K.name + ': кнопка прицела — оптика' + (v.K.wpn.length > 1 ? ', кнопка режима — смена оружия' : '') + (v.K.atgm ? ', «ПТУР» — пуск ракеты (ведите марку на цель)' : '') + '. Джойстик — команды водителю' : 'За рулём: справа ГАЗ и ТОРМОЗ, слева ◀ ▶', 'me');
  squadBoard(v);
  vehHudSync(true);
}
// отделение игрока садится вместе с ним; свободное место водителя/наводчика занимает ближайший боец
function squadBoard(v) {
  const sq = PL.squad; if (!sq) return;
  const ms = sq.members.filter((m) => m.alive && !m.down && !m.veh && !m.carry && !m.nest && !m.mortar && m.pos.distanceTo(v.pos) < 45).sort((a, b) => a.pos.distanceTo(v.pos) - b.pos.distanceTo(v.pos));
  let n = 0;
  const free = ['drive', 'gun'].find((s) => !v.crew[s]);
  for (const m of ms) {
    const seat = n === 0 && free ? free : 'pass';
    if (seat === 'pass' && v.pass.length + ms.filter((q) => q.toVeh === v && q.vehWait === 'pass').length >= v.K.cap) break;
    vehBoardReq(m, v, seat); n++;
  }
  if (n) feed('Отделение: по машинам! (' + n + ')', 'me');
}
HOOK.vehSmokeBtn = () => { if (!B.veh) return false; const v = B.veh.v; if (!v.K.smk) { feed('На ' + v.K.name + ' нет дымовых гранатомётов', 'bad'); return true; } if (!(v.smk > 0)) { feed('«Туча» пуста — пополнение на базе', 'bad'); return true; } vehSmoke(v); vehHudTick(); return true; };
// десант по команде игрока: высадить всех / позвать своих в машину
HOOK.vehTroops = () => {
  if (!B.veh) return false; const v = B.veh.v;
  const al = v.pass.filter((u) => u.alive);
  if (flying(v)) { feed('Десант — только на земле: посадите вертолёт', 'bad'); return true; }
  if (al.length) {
    if (Math.abs(v.sp) > 3) { feed('Сначала остановите машину', 'bad'); return true; }
    let i = 0; for (const u of al) { v.pass.splice(v.pass.indexOf(u), 1); if (u.squad && u.squad.motor && u.squad.mveh === v) { u.squad.ms = 'fight'; u.squad.phase = 'deploy'; u.squad.dropT = B.t; } vehDismount(v, u, i++); }
    feed('Десант, к машине! Спешились: ' + i, 'me'); SS.sfx('rustle', 0.5);
  } else {
    const n0 = PL.squad ? PL.squad.members.filter((m) => m.toVeh === v).length : 0;
    squadBoard(v);
    const n = PL.squad ? PL.squad.members.filter((m) => m.toVeh === v).length : 0;
    if (n === n0) {   // своих рядом нет — зовём ближайших своих бойцов без задачи
      let k = 0; for (const u of units) { if (k >= v.K.cap - v.pass.length || !u.alive || u.team !== PL.team || u.veh || u.toVeh || u.down || u.nest || u.mortar || u.carry || u.patient || (u.squad && u.squad.motor) || u.pos.distanceTo(v.pos) > 30) continue; vehBoardReq(u, v, 'pass'); k++; }
      feed(k ? 'По машинам! Садятся: ' + k : 'Рядом нет своих для посадки', k ? 'me' : 'bad');
    }
  }
  vehHudTick(); return true;
};
// выход: на ходу машина сначала тормозит (водитель-ИИ тоже), выпрыгнуть сразу — повторным нажатием, с риском
function vehExitReq() {
  if (B.veh.v.K.air && heliExitReq()) return;
  const v = B.veh.v, sp = Math.abs(v.sp);
  if (sp < 2.5) { vehExit(); return; }
  if (B.veh.stopX && B.t - B.veh.stopX < 4) {   // второе нажатие — прыжок на ходу
    const d = sp > 6 ? (sp - 5) * 7 : 0; vehExit(); PL.runT = B.t + 2;
    if (d > 0) { hurtPlayer(d, null, Math.random() < 0.5 ? 'shinL' : 'shinR'); feed('Выпрыгнули на ходу (' + Math.round(sp * 3.6) + ' км/ч)', 'bad'); }
    return;
  }
  B.veh.stopX = B.t; v.holdT = B.t + 6;
  feed('Тормозим… выход после остановки (нажмите ещё раз — прыгать на ходу)', 'me');
}
function vehExit(forced) {
  if (!B.veh) return;
  const { v, seat } = B.veh; PL.runT = Math.max(PL.runT || 0, B.t + 1.2);
  if (seat === 'gun') vehAmmoOut(v);
  v.crew[seat] = null; B.veh = null; gunVis(v, true); pitHide();
  // своё отделение спешивается вместе с игроком (наводчик остаётся прикрывать)
  if (!forced && PL.squad) {
    let i = 0;
    for (const u of v.pass.slice()) if (u.squad === PL.squad && u.alive) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, ++i); }
    const d = v.crew.drive; if (d && d !== PL && d.squad === PL.squad && v.crew.gun) { v.crew.drive = null; vehDismount(v, d, ++i); }
    if (i) feed('Отделение: к машине! Спешиться!', 'me');
  }
  if (!v.crew.gun && v.crew.drive && v.crew.drive !== PL && (!v.crewed || v.crew.drive.squad === PL.squad)) { v.crew.gun = v.crew.drive; v.crew.gun.seat = 'gun'; v.crew.drive = null; }   // водитель без игрока — к пулемёту, прикрывать
  if (!v.crew.gun && v.pass.length) { const u = v.pass.shift(); v.crew.gun = u; u.seat = 'gun'; }
  const r = v.K.wid / 2 + 0.8, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  const tries = [[-r, v.K.doorZ[0]], [r, v.K.doorZ[0]], [0, v.K.len / 2 + 1], [-r, 1.5], [r, -1.5]];
  let ok = tries[0];
  for (const t of tries) { const x = v.pos.x + t[0] * c + t[1] * s, z = v.pos.z - t[0] * s + t[1] * c; if (!solidAt(x, z, 0.4)) { ok = t; break; } }
  P.x = v.pos.x + ok[0] * c + ok[1] * s; P.z = v.pos.z - ok[0] * s + ok[1] * c; P.yaw = v.yaw; P.pitch = 0;
  if (seat === 'gun' && !HOOK.dead) SS.selectRifle(B.prevW != null && !RIFLES[B.prevW].mounted ? B.prevW : B.loadout[0]);
  if (!forced) SS.sfx('click', 0.5);
  vehHudSync(false);
}
function vehSeat() {
  if (!B.veh) return; const v = B.veh.v;
  const from = B.veh.seat, to = from === 'gun' ? 'drive' : 'gun', other = v.crew[to];
  if (flying(v) && !(other && other.alive) && !v.pass.some((u) => u.alive)) { feed('В воздухе ручку управления не бросить: рядом нет второго члена экипажа', 'bad'); return; }
  if (from === 'gun') vehAmmoOut(v);
  v.crew[to] = PL; v.crew[from] = other && other !== PL && other.alive ? other : null; if (v.crew[from]) v.crew[from].seat = from;
  if (!v.crew[from] && v.pass.length) { const u = v.pass.shift(); v.crew[from] = u; u.seat = from; feed((from === 'drive' ? 'За руль сел ' : 'К пулемёту встал ') + (u.name || clsName(u.cls)), 'me'); }
  B.veh.seat = to; gunVis(v, to !== 'gun');
  if (to === 'gun') { B.prevW = B.prevW != null ? B.prevW : S.rifle; plGun(v); P.yaw = v.yaw + v.tur.rotation.y; P.pitch = 0; v.lastYaw = v.yaw; v.lastP = vehGunPitchBase(v); }
  else { SS.selectRifle(B.prevW != null && !RIFLES[B.prevW].mounted ? B.prevW : B.loadout[0]); P.yaw = v.yaw; P.pitch = -0.12; }
  SS.sfx('rustle', 0.4); feed(v.K.air ? (to === 'gun' ? 'Вы стрелок: джойстик и стрелки — команды пилоту' : 'Вы за штурвалом') : to === 'gun' ? (B.veh && B.veh.v.kind === 'bmp' ? 'Пересел к пушке' : 'Пересел к пулемёту') : 'Пересел за руль', 'me'); vehHudSync(true);
}
HOOK.vehGunSwap = function () {
  if (!B.veh || B.veh.seat !== 'gun') return; const v = B.veh.v; if (v.K.wpn.length < 2) return;
  vehAmmoOut(v); v.gunW = v.gunW === v.K.wpn[0] ? v.K.wpn[1] : v.K.wpn[0]; v.wp = W_(v.gunW); plGun(v);
  SS.sfx('click', 0.7); if (HOOK.toast) HOOK.toast(v.gunW === 'kpvt' ? 'КПВТ 14,5 мм — по технике и дальним целям' : v.gunW === '2a42' ? '2А42 30 мм ОФЗ — по технике, укрытиям и группам' : 'ПКТ 7,62 мм — по пехоте');
};
HOOK.vehInput = function (mx, my) {
  if (!B.active || !B.veh) return false;
  if (B.veh.v.K.air) { const K = HOOK.heliK || {}; B.veh.thr = my; B.veh.str = mx; B.veh.vz = clamp((DRN.vz || 0) + (K.Space ? 1 : 0) - (K.KeyC ? 1 : 0), -1, 1); return true; }
  const P2 = SS.PAD || {}, pd = P2.gas || P2.brake || P2.l || P2.r;
  B.veh.thr = pd ? (P2.gas ? 1 : 0) - (P2.brake ? 1 : 0) : my; B.veh.str = pd && (P2.l || P2.r) ? (P2.r ? 1 : 0) - (P2.l ? 1 : 0) : mx;
  return true;
};
HOOK.vehSeat = () => vehSeat();
HOOK.noFire = () => !!(B.active && B.veh && B.veh.seat === 'drive');
HOOK.heliOn = () => !!(B.active && B.veh && B.veh.v.K.air);
HOOK.inVeh = () => !!(B.active && B.veh);
HOOK.vehPri = () => (B.veh ? B.veh.v.K.wpn[0] : 'kpvt');
HOOK.vehSeatNow = () => (B.active && B.veh ? B.veh.seat : null);
// угол «корпус под пушкой»: наклон и крен корпуса в направлении башни
function vehGunPitchBase(v) { const t = v.tur.rotation.y; return (v.pitch + v.sus.p) * Math.cos(t) - (v.roll + v.sus.r) * Math.sin(t); }
const _vq = new V3();
HOOK.vehCam = function (cam, dt) {
  if (!B.active || !B.veh || !PL.alive) return '';
  const v = B.veh.v, K = v.K; dt = dt || 0.016;
  if (B.veh.seat === 'gun') {
    // башня не стабилизирована: поворот и качка корпуса уводят прицел; привод башни — с конечной скоростью
    // стабилизатор (у БМП-2 — двухплоскостной): часть поворота и качки корпуса башня гасит сама
    const stab = K.stab || 0, dy = angDiff(v.yaw, v.lastYaw); v.lastYaw = v.yaw; P.yaw += dy * (1 - stab);
    const jam = v.sys.tur < 0.2, tr = K.trav * (v.sys.tur < 0.6 ? 0.5 : 1) * (S0ok(v) ? 1 : 0.6);
    const want = angDiff(P.yaw, v.yaw), cur = v.tur.rotation.y;
    v.tur.rotation.y = jam ? cur : cur + clamp(angDiff(want, cur), -tr * dt, tr * dt);
    P.yaw = v.yaw + v.tur.rotation.y;
    const pb = vehGunPitchBase(v); P.pitch += (pb - v.lastP) * 0.85 * (1 - stab); v.lastP = pb;
    const rel = clamp(P.pitch - pb, K.elev[0], K.elev[1]); P.pitch = pb + rel; v.gunPiv.rotation.x = rel;
    v.g.updateMatrixWorld(true); v.sight.getWorldPosition(_vq); cam.position.copy(_vq);
    cam.rotation.z += ((v.roll + v.sus.r) * Math.cos(v.tur.rotation.y) + (v.pitch + v.sus.p) * Math.sin(v.tur.rotation.y)) * 0.8;
    if (K.air) { if (pitWant(v)) pitCam(v, cam, dt); else pitHide(); }
    return 'fp';
  }
  if (K.air) { if (pitWant(v)) return pitCam(v, cam, dt); pitHide(); return heliCam(v, cam, dt); }
  // за рулём: камера сзади; если обзор не трогали — плавно возвращается за корму
  if (Math.abs(angDiff(P.yaw, B.veh.camY == null ? P.yaw : B.veh.camY)) > 1e-4) B.veh.lookT = B.t;
  if (B.t - (B.veh.lookT || 0) > 1.6 && Math.abs(v.sp) > 3) P.yaw += angDiff(v.yaw, P.yaw) * Math.min(1, dt * 1.5);
  B.veh.camY = P.yaw;
  const pc = clamp(P.pitch, -0.7, 0.3), d = K.camD, cy = Math.cos(pc);
  let x = v.pos.x + Math.sin(P.yaw) * cy * d, z = v.pos.z + Math.cos(P.yaw) * cy * d, y = v.pos.y + K.camH - Math.sin(pc) * d * 0.8;
  y = Math.max(y, terrainG(x, z) + 0.7);
  cam.position.set(x, y, z); cam.rotation.set(pc - 0.1, P.yaw, 0);
  return 'tp';
};
// дрон перехватывает ввод, огонь и камеру
const _vin = HOOK.vehInput;
HOOK.vehInput = function (mx, my, dt, K) {
  if (DRN.on) { DRN.on.mx = mx; DRN.on.my = my; DRN.on.kz = K ? (K.Space ? 1 : 0) - (K.KeyC ? 1 : 0) : 0; return true; }
  HOOK.heliK = K; return _vin ? _vin(mx, my, dt, K) : false;
};
const _nf = HOOK.noFire;
HOOK.noFire = function () {
  if (DRN.on) { if (DRN.on.kind === 'rec' && B.t > DRN.on.fireT) { DRN.on.fireT = B.t + 0.8; droneMark(); } else if (DRN.on.kind === 'fpv' && DRN.on.d.t > 0.6) { const d = DRN.on.d; droneExit(); fpvBoom(d, d.pos.clone(), null); } return true; }
  return _nf ? _nf() : false;
};
const _vcam0 = HOOK.vehCam;
HOOK.vehCam = function (cam, dt) {
  if (DRN.on && DRN.on.d && !DRN.on.d.dead) {
    const d = DRN.on.d; cam.position.copy(d.pos); cam.position.y -= 0.12;
    cam.rotation.set(P.pitch, P.yaw, DRN.on.kind === 'fpv' ? clamp(-(DRN.on.turn || 0) * 0.4, -0.5, 0.5) : 0);
    d.mesh.visible = false; return 'tp';
  }
  return _vcam0 ? _vcam0(cam, dt) : '';
};
const S0ok = (v) => v.sys.eng > 0;   // привод башни от бортсети: без мотора — вручную, медленнее
// плашка техники: название, место, скорость, передача, состояние узлов
function vehHudSync(on) {
  if (!on && SS.PAD && SS.PAD.reset && (SS.PAD.cruise || SS.PAD.gas)) SS.PAD.reset();
  const h = $('vehHud'), bs = $('bSeat'); if (h) h.hidden = !on; if (bs) bs.hidden = !on;
  { const e = $('bVSmoke'); if (e) e.hidden = !(on && B.veh && B.veh.v.K.smk); } { const e = $('bTroops'); if (e) e.hidden = !on; } { const e = $('bTow'); if (e) e.hidden = !(on && B.veh && B.veh.seat === 'drive' && (B.tow || towCand())); const t = $('towTxt'); if (t) t.textContent = B.tow ? 'СНЯТЬ' : 'ТРОС'; } { const e = $('bAtgm'); if (e) e.hidden = !(on && B.veh && B.veh.seat === 'gun' && B.veh.v.K.atgm); }
  document.body.classList.toggle('inveh', !!on); document.body.classList.toggle('drive', !!(on && B.veh && B.veh.seat === 'drive' && !B.veh.v.K.air));
  { const a = !!(on && B.veh && B.veh.v.K.air); document.body.classList.toggle('heli', a); document.body.classList.toggle('hpilot', a && B.veh.seat === 'drive'); hgunSync(); const u = $('bDrUp'), d = $('bDrDn'); if (u) u.lastElementChild.textContent = 'ВВЕРХ'; if (d) d.lastElementChild.textContent = 'ВНИЗ'; }
}
function vehHudTick() {
  if (!B.veh) return; const v = B.veh.v, h = $('vehHud'); if (!h) return;
  { const e = $('vSmokeTxt'); if (e) e.textContent = 'ДЫМ ' + (v.smk || 0); const b = $('bVSmoke'); if (b) b.disabled = !(v.smk > 0); }
  { const e = $('troopsTxt'); if (e) e.textContent = v.pass.some((u) => u.alive) ? 'ВЫСАДКА' : 'ПОСАДКА'; }
  if (!v.K.air) { const e = $('bAtgm'); if (e) { e.hidden = !(B.veh.seat === 'gun' && v.K.atgm); const t = $('atgmTxt'); if (t) t.textContent = 'ПТУР ' + v.atgm; e.disabled = !(v.atgm > 0); } }
  if (v.K.air) { heliHud(v); return; }
  const k = Math.max(0, v.hp / v.K.hp), S0 = v.sys, gun = B.veh.seat === 'gun';
  const dr = v.crew.drive && v.crew.drive !== PL ? v.crew.drive : null, gn = v.crew.gun && v.crew.gun !== PL ? v.crew.gun : null;
  $('vehName').textContent = v.K.short + ' · ' + (gun ? 'НАВОДЧИК · ' + (dr ? 'водитель есть' : 'нет водителя') : 'ВОДИТЕЛЬ · ' + (gn ? 'наводчик есть' : 'нет наводчика')) + (v.pass.length ? ' · десант ' + v.pass.length + '/' + v.K.cap : '');
  const bad = [];
  if (S0.eng <= 0) bad.push('ДВИГАТЕЛЬ ВЫВЕДЕН'); else if (S0.eng < 0.5) bad.push('двигатель повреждён');
  if (S0.whl < 0.5) bad.push('колёса пробиты'); if (S0.tur < 0.2) bad.push('БАШНЯ ЗАКЛИНЕНА'); else if (S0.tur < 0.6) bad.push('привод башни');
  if (v.fire) bad.push('ПОЖАР');
  $('vehInfo').textContent = Math.round(Math.abs(v.sp) * 3.6) + ' км/ч · ' + (v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : v.gear) + (v.swim ? ' · на плаву' : '') + (bad.length ? ' · ' + bad.join(' · ') : k < 0.5 ? ' · повреждён' : '');
  const f = $('vehHp'); f.style.transform = 'scaleX(' + k.toFixed(3) + ')'; f.style.background = k < 0.25 ? '#ff7a5c' : k < 0.5 ? '#f2c94c' : '#9fdc7a';
}
// --- звук мотора: одна «голосовая» цепочка на ближайшую машину; обороты и переключения передач слышны ---
const ENG = { on: false };
function engStart() {
  const AC = SS.getAC(); if (!AC || ENG.on || !S.sound) return;
  const o1 = AC.createOscillator(), o2 = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain();
  o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = 18; f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 2; g.gain.value = 0;
  o1.connect(f); o2.connect(f); f.connect(g); g.connect((SS.getOut && SS.getOut()) || AC.destination); o1.start(); o2.start();
  Object.assign(ENG, { on: true, o1, o2, f, g, AC });
}
function engStop() { if (!ENG.on) return; try { ENG.o1.stop(); ENG.o2.stop(); ENG.g.disconnect(); } catch (e) { /* уже остановлен */ } ENG.on = false; }
function engTick() {
  let best = null, bd = 160;
  for (const v of VEH) { if (!v.alive || (v.K.air ? !(v.rot > 0.05) : v.sys.eng <= 0 || (!v.crew.drive && !(B.veh && B.veh.v === v)))) continue; const d = v.pos.distanceTo(camera.position); if (d < bd) { bd = d; best = v; } }
  if (!best || !S.sound) { if (ENG.on) ENG.g.gain.setTargetAtTime(0, ENG.AC.currentTime, 0.2); return; }
  engStart(); if (!ENG.on) return;
  if (best.K.air) { heliSound(best, bd); return; }
  const v = best, rpm = v.rpm, mine = B.veh && B.veh.v === v, t = ENG.AC.currentTime, load = Math.abs(B.veh && mine ? B.veh.thr : 0.5);
  const base = v.K.mass > 10000 ? 24 : 34, f0 = base * (1 + rpm * 2.4) * (v.sys.eng < 0.5 ? 0.9 + Math.random() * 0.15 : 1);
  ENG.o1.frequency.setTargetAtTime(f0, t, 0.08); ENG.o2.frequency.setTargetAtTime(f0 * 0.5, t, 0.08); ENG.f.frequency.setTargetAtTime(240 + rpm * 650 + load * 200, t, 0.15);
  ENG.g.gain.setTargetAtTime((mine ? 0.06 : 0.1 * clamp(20 / (bd + 10), 0, 1)) * (0.55 + rpm * 0.5 + load * 0.15), t, 0.15);
}
// --- появление техники ---
function vehSpot(team, side, fwd) {
  const b = B.wm[team], tg = advAttPos(team), dx = tg.x - b[0], dz = tg.z - b[1], d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d;
  for (let k = 0; k < 12; k++) {
    const s = side + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3, x = b[0] + fx * fwd - fz * s, z = b[1] + fz * fwd + fx * s;
    const yaw = faceYaw(fx, fz), tmp = { K: VK.btr, team, pos: new V3(x, 0, z) };
    if (!vehBlocked(tmp, x, z, yaw)) return { p: new V3(x, terrainG(x, z), z), yaw };
  }
  return { p: new V3(b[0] + fx * fwd, 0, b[1] + fz * fwd), yaw: faceYaw(fx, fz) };
}
function vehSpawn(kind, team, crew, slot) {
  const sp = vehSpot(team, slot === 0 ? 9 : slot === 2 ? 22 : -9, slot === 0 ? 10 : slot === 2 ? 4 : 12), v = vehMake(kind, team, sp.p, sp.yaw);
  v.slot = slot; v.crewed = crew;
  if (crew) { vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun'); }
  if (slot === 0) { const g = squads.find((q) => q.motor && q.team === team); if (g) { g.mveh = v; g.ms = 'load'; g.loadT = B.t; v.mode = 'wait'; } }
  return v;
}
function vehNear(kind, team, p, yaw, side) {
  const c = Math.cos(yaw), sn = Math.sin(yaw), K = VK[kind];
  for (let k = 0; k < 14; k++) {
    const s2 = side + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3, f = (k % 3) * 3, x = p.x + s2 * c - f * sn, z = p.z - s2 * sn - f * c;
    if (!vehBlocked({ K, team, pos: p }, x, z, yaw) && terrainG(x, z) > -0.5) return vehMake(kind, team, new V3(x, terrainG(x, z), z), yaw);
  }
  return null;
}
// обычный бой: у игрока (человека) — свой «Тигр» и БТР-80 с наводчиком; водит игрок, тройка садится с ним
function vehSetupBattle(p, yaw) {
  if (B.match) return; vehClear(); if (!BATTLE_MAP || PL.robot) return;
  if (HOOK.chute) { heliPlace(p, yaw); return; }
  vehNear('tigr', PL.team, p, yaw, 7);
  const ck = B.camp && B.camp.cfg && VK[B.camp.cfg.veh] ? B.camp.cfg.veh : 'btr';
  const b = vehNear(ck, PL.team, p, yaw, ck === 'bmp' ? -11 : -10); if (b) vehCrewAdd(b, 'gun');
  if (ck !== 'bmp') { const m = vehNear('bmp', PL.team, p, yaw, -22); if (m) vehCrewAdd(m, 'gun'); }   // БМП-2 — тоже на базе: садитесь и воюйте
  heliPlace(p, yaw);
}
// «Наступление»: у каждой стороны БТР-80 с экипажем и мотострелками; «Тигр» — свободный у своих, с экипажем у противника
const VSLOT = ['btr', 'tigr', 'bmp'];
// модели техники собираются при загрузке боя, а не в тот миг, когда машина выезжает на поле
function vehWarm() { for (const t of ['h', 'r']) for (const k in VK) { if (k === 'heli' && !ADVM() && t !== B.side) continue; vehGeo(k, t); } }
function vehSetupAdv() { vehClear(); for (const t of ['h', 'r']) { vehSpawn('btr', t, true, 0); vehSpawn('tigr', t, t !== B.side, 1); vehSpawn('bmp', t, true, 2); } heliPlaceAdv(); }
/* ================= вертолёт ================= */
// Управление рассчитано на телефон: джойстик вперёд/назад — скорость, вбок — разворот с креном, стрелки (Пробел/C) — высота.
// Отпустили всё — машина сама гасит скорость и висит. Садится мягко, если снижаться на малой скорости.
function heliGeo(o, OL, OD, DK, GL, M, R, G, LT) {
  const BL = 0x9fb0b5;
  o.body = merge([
    // фюзеляж: нос, кабины, грузовой отсек, переход в балку
    M(LOFT([hexS(-6.1, 0.3, 1.25, 0.42, 1.5, 0.3, 1.72), hexS(-5.5, 0.62, 0.98, 0.78, 1.5, 0.5, 1.95), hexS(-3.6, 0.8, 0.82, 0.95, 1.6, 0.7, 2.2), hexS(-2.2, 0.85, 0.78, 1.05, 1.6, 0.85, 2.6),
      hexS(1.9, 0.85, 0.8, 1.05, 1.6, 0.85, 2.62), hexS(3.4, 0.5, 1.45, 0.68, 1.95, 0.5, 2.6)], OL)),
    M(LOFT([hexS(3.2, 0.42, 1.55, 0.58, 2.0, 0.42, 2.6), hexS(9.0, 0.16, 2.2, 0.22, 2.42, 0.16, 2.7)], OL)),
    // двигатели и редуктор сверху
    M(LOFT([hexS(-2.3, 0.55, 2.55, 0.72, 2.85, 0.5, 3.15), hexS(-1.6, 0.7, 2.5, 0.88, 2.9, 0.62, 3.35), hexS(1.6, 0.6, 2.5, 0.75, 2.9, 0.5, 3.35), hexS(2.9, 0.25, 2.5, 0.35, 2.7, 0.2, 2.9)], OD)),
    M(CY(0.2, 0.34, 0.7, 0, 3.6, 0, DK, 0, 0, 0, 10)),
    // две «ступеньки» фонарей кабины: стрелок впереди, лётчик выше и сзади
    G(LOFT([hexS(-5.35, 0.3, 1.85, 0.42, 1.95, 0.2, 2.0), hexS(-4.9, 0.45, 1.85, 0.52, 2.1, 0.32, 2.42), hexS(-4.2, 0.45, 1.9, 0.52, 2.15, 0.34, 2.5), hexS(-3.8, 0.4, 2.0, 0.44, 2.1, 0.3, 2.3)], GL)),
    G(LOFT([hexS(-3.75, 0.4, 2.1, 0.46, 2.3, 0.28, 2.45), hexS(-3.3, 0.48, 2.1, 0.56, 2.5, 0.36, 2.95), hexS(-2.6, 0.5, 2.2, 0.58, 2.6, 0.38, 3.02), hexS(-2.2, 0.45, 2.4, 0.5, 2.6, 0.34, 2.85)], GL)),
    ...[-1, 1].flatMap((s) => [
      M(CY(0.3, 0.34, 0.5, s * 0.42, 2.98, -2.35, DK, Math.PI / 2, 0, 0, 12)),   // воздухозаборники
      MI(CY(0.17, 0.17, 0.3, s * 0.82, 2.9, 1.2, 0x3a2f28, 0, 0, Math.PI / 2, 10), 3),    // выхлоп
      // крыло с обратным V, блоки НАР и пушечные контейнеры
      M(BX(2.3, 0.12, 1.25, s * 2.05, 1.85, 0.35, OL, 0, 0, -s * 0.2)),
      M(CY(0.3, 0.3, 1.75, s * 2.05, 1.32, 0.2, OD, Math.PI / 2, 0, 0, 14)), M(CY(0.25, 0.25, 0.06, s * 2.05, 1.32, -0.7, DK, Math.PI / 2, 0, 0, 12)),
      ...[0, 1, 2, 3, 4, 5].map((i) => R(CY(0.045, 0.045, 0.05, s * 2.05 + Math.cos(i * 1.047) * 0.15, 1.32 + Math.sin(i * 1.047) * 0.15, -0.74, 0x0c0c0c, Math.PI / 2, 0, 0, 6))),
      M(CY(0.2, 0.2, 2.0, s * 2.95, 1.12, 0.25, OD, Math.PI / 2, 0, 0, 12)), M(CY(0.035, 0.035, 0.9, s * 2.95 - 0.05, 1.08, -1.1, DK, Math.PI / 2)), M(CY(0.035, 0.035, 0.9, s * 2.95 + 0.05, 1.08, -1.1, DK, Math.PI / 2)),
      M(BX(0.1, 0.35, 0.6, s * 2.05, 1.65, 0.3, OD)), M(BX(0.1, 0.35, 0.6, s * 2.95, 1.42, 0.3, OD)),
      // дверь и окна десанта, стойки шасси
      M(BX(0.03, 1.25, 1.35, s * 1.0, 1.55, -0.9, OD)), ...[-1.25, -0.6, 0.5, 1.15].map((z) => MI(BX(0.03, 0.3, 0.34, s * 1.02, 1.95, z, GL, 0, 0, 0), 3)),
      M(BX(0.12, 0.75, 0.12, s * 1.32, 0.72, 1.7, DK, 0, 0, s * 0.35)), M(BX(1.5, 0.08, 0.7, s * 0.85, 2.45, 8.3, OL)),   // стабилизатор
      MI(BX(0.05, 0.42, 0.42, s * 0.62, 2.2, 4.4, 0xb8bdb0), 12),
    ]),
    M(BX(0.12, 0.6, 0.12, 0, 0.7, -4.1, DK)),
    // киль и хвостовая опора
    M(LOFT([hexS(8.5, 0.1, 2.3, 0.14, 3.2, 0.05, 3.3), hexS(9.3, 0.1, 2.3, 0.14, 3.6, 0.07, 4.3), hexS(10.1, 0.06, 2.9, 0.08, 3.9, 0.05, 4.7)], OL)),
    M(BX(0.06, 0.06, 1.2, 0, 1.75, 8.6, DK, 0.5)), M(CY(0.02, 0.02, 1.4, 0.3, 1.5, -6.4, DK, Math.PI / 2)), M(CY(0.02, 0.02, 2.2, 0, 3.1, 5.6, DK, 1.45)),
    M(BX(0.06, 0.5, 0.06, 0, 3.4, 9.5, BL)),
  ]);
  o.wheel = merge([R(CY(0.36, 0.36, 0.24, 0, 0, 0, 0x161616, 0, 0, Math.PI / 2, 14)), M(CY(0.17, 0.17, 0.26, 0, 0, 0, OD, 0, 0, Math.PI / 2, 8))]);
  o.tur = merge([M(CY(0.3, 0.24, 0.24, 0, -0.06, 0, OD, 0, 0, 0, 12)), M(BX(0.3, 0.22, 0.4, 0, -0.24, -0.08, DK))]);
  o.barrel = merge([...[-1, 1].flatMap((a) => [M(CY(0.022, 0.022, 0.95, a * 0.035, 0.03, -0.5, DK, Math.PI / 2)), M(CY(0.022, 0.022, 0.95, a * 0.035, -0.03, -0.5, DK, Math.PI / 2))]), M(CY(0.07, 0.07, 0.2, 0, 0, -0.25, DK, Math.PI / 2))]);
  o.muzZ = -1.0; o.pivY = -0.24; o.pivZ = -0.15;
  // несущий винт: 5 лопастей, рулевой — 3
  const bl = []; for (let i = 0; i < 5; i++) { const a = i / 5 * TAU, r = 4.6; bl.push(M(BX(8, 0.05, 0.42, Math.cos(a) * r, -0.02, -Math.sin(a) * r, 0x2b2d2c, 0, a))); bl.push(M(BX(0.9, 0.1, 0.14, Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45, DK, 0, a))); bl.push(M(BX(0.5, 0.055, 0.43, Math.cos(a) * 8.4, -0.02, -Math.sin(a) * 8.4, LT, 0, a))); }
  bl.push(M(CY(0.26, 0.3, 0.3, 0, 0, 0, DK, 0, 0, 0, 12))); o.rotor = merge(bl);
  const tb = []; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; tb.push(M(BX(0.04, 1.5, 0.22, 0, Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0x2b2d2c, a))); } tb.push(M(CY(0.1, 0.1, 0.3, 0, 0, 0, DK, 0, 0, Math.PI / 2))); o.trotor = merge(tb);
}
const HDISC = new THREE.CircleGeometry(1, 40), hdM = new THREE.MeshBasicMaterial({ color: 0x1c1f1d, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
function heliInit(v, G) {
  v.rotor = new THREE.Group(); v.rotor.position.set(0, 3.98, 0); v.trotor = new THREE.Group(); v.trotor.position.set(-0.32, 4.0, 9.55);
  const a = new THREE.Mesh(G.rotor, vehMat), b = new THREE.Mesh(G.trotor, vehMat); a.castShadow = SHD; a.frustumCulled = false; v.rotor.add(a); v.trotor.add(b);
  v.disc = new THREE.Mesh(HDISC, hdM); v.disc.rotation.x = -Math.PI / 2; v.disc.scale.set(8.65, 8.65, 1); v.disc.position.copy(v.rotor.position); v.disc.visible = false;
  v.tdisc = new THREE.Mesh(HDISC, hdM); v.tdisc.rotation.y = Math.PI / 2; v.tdisc.scale.set(1.6, 1.6, 1); v.tdisc.position.copy(v.trotor.position); v.tdisc.visible = false;
  v.hull.add(v.rotor, v.trotor, v.disc, v.tdisc);
  v.rot = 0; v.rotA = 0; v.vy = 0; v.land = true; v.alt = 0; v.nar = v.K.nar; v.upk = v.K.upk; v.g30 = v.K.g30; v.hgun = v.hgun || '30'; v.narQ = 0; v.narT = 0; v.upkT = 0; v.pod = 1; v.aim = { pt: new V3(), D: 0, ok: true };
}
// опора под машиной: рельеф или поверхность воды
const heliGnd = (x, z) => Math.max(terrainG(x, z), -1.0);
// столкновения: фюзеляж и диск винта — с домами, стенами, деревьями и техникой на этой высоте
function heliHit(v, x, y, z, yaw) {
  if (B.match && !inArena({ x, z }, 3)) return 'edge';
  if (Math.abs(x) > 690 || z < -2290 || z > 550) return 'edge';
  if (y - heliGnd(x, z) > 32) return null;
  const c = Math.cos(yaw), s = Math.sin(yaw), seg = (ax, az, bx, bz, h) => {
    _vs0.set(x + ax * c + az * s, y + h, z - ax * s + az * c); _vs1.set(x + bx * c + bz * s, y + h, z - bx * s + bz * c);
    for (const cv of _vc) if (segBox(cv, _vs0, _vs1) != null) return 'wall';
    if (SS.obstHit(_vs0, _vs1) != null) return 'tree';
    for (const o of VEH) if (o !== v && Math.abs(o.pos.x - x) < 16 && Math.abs(o.pos.z - z) < 16 && segBox(o.boxes[0], _vs0, _vs1) != null) return 'veh';
    return null;
  };
  _vc.length = 0; for (const cv of covers) if (Math.abs(cv.c.x - x) < 22 && Math.abs(cv.c.z - z) < 22 && cv.h > 0.8) _vc.push(cv);
  return seg(-0.8, -6, 0.8, 3, 1.1) || seg(0.8, -6, -0.8, 3, 2.3) || seg(0, 3, 0, 9.8, 2.4) || seg(-7, 0, 7, 0, 3.95) || seg(0, -7, 0, 7, 3.95) || null;
}
function heliPose(v) {
  const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw), fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), b = v.boxes[0];
  v.g.position.copy(v.pos); v.g.rotation.set(v.pitch, v.yaw, v.roll); b.c.copy(v.pos); b.u.set(rx, 0, rz); b.n.set(-fx, 0, -fz);
}
function heliSpin(v, dt) {
  v.rotA += v.rot * 26 * dt; v.rotor.rotation.y = v.rotA; v.trotor.rotation.x = v.rotA * 2.3;
  const f = v.rot > 0.55; if (v.disc.visible !== f) { v.disc.visible = f; v.tdisc.visible = f; }
}
const HELI_UP = 0.85;   // обороты, с которых можно взлетать
function heliFly(v, thr, str, dt) {
  const K = v.K, S0 = v.sys, me = B.veh && B.veh.v === v, d0 = v.crew.drive, man = d0 === PL ? PL.alive : !!(d0 && d0.alive), pw = S0.eng <= 0 ? 0 : S0.eng < 0.5 ? 0.6 : 1;
  const vz = me && man ? B.veh.vz || 0 : -0.45;   // без лётчика машина сама медленно снижается и садится
  if (!me || !man) { thr = 0; str = 0; }
  // ведёте огонь в сторону от носа — машина сама разворачивается туда, куда вы смотрите; джойстик вбок это отменяет
  v.noseT = Math.max(0, (v.noseT || 0) - dt);
  if (me && man && !v.land && B.veh.seat === 'drive' && ((SS.held && SS.held()) || v.narQ > 0) && Math.abs(str) < 0.25) { const a = angDiff(P.yaw, v.yaw); if (Math.abs(a) > (v.noseT > 0 ? 0.12 : 0.4)) { v.noseT = 0.3; str = clamp(-a * 1.8, -1, 1); } }
  const want = pw && man && !(v.land && !me) ? 1 : v.land ? 0 : 0.78;
  v.rot += clamp(want - v.rot, -0.14 * dt, 0.3 * dt); v.rpm = v.rot; heliSpin(v, dt);
  const gy = heliGnd(v.pos.x, v.pos.z);
  if (v.land) {
    v.vel.multiplyScalar(Math.max(0, 1 - dt * 5)); v.sp = 0; v.vy = 0; v.yr = 0; v.alt = 0; v.gear = 0;
    vehGround(v, dt * 6); vehWheels(v, false); heliBase(v, dt);
    if (terrainH(v.pos.x, v.pos.z) < -1.2) { v.pos.y = Math.max(v.pos.y, -1.6); heliPose(v); vehDamage(v, 25 * dt, '', null); }
    if (!me && v.pass.length && v.rot < 0.5) { let i = 0; for (const u of v.pass.splice(0)) vehDismount(v, u, i++); }
    if (vz > 0.2 && pw) {
      if (v.rot >= HELI_UP) { v.land = false; v.vy = 1.2; v.y0 = v.pos.y; if (me && !v.flew) { v.flew = true; feed('Взлёт! Отпустите всё — машина зависнет', 'me'); } }
      else if (B.t > (v.spT || 0)) { v.spT = B.t + 3; feed('Раскрутка винта…', 'me'); }
    }
    return;
  }
  // --- в воздухе
  const fx0 = -Math.sin(v.yaw), fz0 = -Math.cos(v.yaw), rx0 = -fz0, rz0 = fx0;
  let vf = v.vel.x * fx0 + v.vel.z * fz0, vl = v.vel.x * rx0 + v.vel.z * rz0;
  const lim = pw ? 0.55 + 0.45 * pw : 0.45, tv = thr > 0 ? thr * K.vMax * lim : thr * K.rev * lim;
  const acc = clamp((tv - vf) * 0.75, -9, 8); vf += acc * dt; vl *= Math.max(0, 1 - dt * 1.4);
  // разворот; без рулевого винта машину закручивает
  const tail = S0.whl < 0.35 ? (0.35 - S0.whl) * 3.2 : 0, yt = -str * (1.25 - 0.45 * clamp(Math.abs(vf) / 40, 0, 1)) * (S0.whl < 0.35 ? 0.5 : 1) + tail;
  v.yr += (yt - v.yr) * Math.min(1, dt * 3.2); const ny = v.yaw + v.yr * dt;
  // высота: набор/снижение, у земли — «подушка», впереди склон — помощь набором
  let ty = vz * (vz > 0 ? 9 * pw : 8);
  if (!pw) ty = vz > 0.2 ? -3.4 : -6.5;                  // авторотация: «ВВЕРХ» перед землёй смягчает удар
  else { if (v.alt < 9 && ty < 0) ty = Math.max(ty, -(1.1 + v.alt * 0.75)); if (v.hp < K.hp * 0.15) ty = Math.min(ty, 2.5); }
  const spd = Math.hypot(v.vel.x, v.vel.z);
  if (pw && vz >= 0 && spd > 6) { let need = 0; for (const t of [0.6, 1.2, 2]) { const h = heliGnd(v.pos.x + v.vel.x * t, v.pos.z + v.vel.z * t) + 5; if (h > v.pos.y) need = Math.max(need, (h - v.pos.y) / t); } if (need > 0) ty = Math.max(ty, Math.min(12, need * 1.4)); }
  if (v.pos.y - gy > 190 && ty > 0) ty = 0;
  v.vy += clamp((ty - v.vy) * 2.6, -9, 9) * dt;
  // --- перемещение
  const fx = -Math.sin(ny), fz = -Math.cos(ny), nvx = fx * vf - fz * vl, nvz = fz * vf + fx * vl;
  const nx = v.pos.x + nvx * dt, nz = v.pos.z + nvz * dt, nY = v.pos.y + v.vy * dt, hit = heliHit(v, nx, nY, nz, ny);
  if (!hit) { v.pos.set(nx, nY, nz); v.yaw = ny; v.vel.set(nvx, 0, nvz); }
  else if (hit === 'edge') { v.pos.y = nY; v.yaw = ny; v.vel.multiplyScalar(Math.max(0, 1 - dt * 6)); if (heliHit(v, v.pos.x, v.pos.y, v.pos.z, v.yaw) === 'edge') { v.pos.x = clamp(v.pos.x, -689, 689); v.pos.z = clamp(v.pos.z, -2289, 549); } if (me && B.t > (v.edT || 0)) { v.edT = B.t + 4; feed('Граница района боя — разворачивайтесь', 'bad'); } }
  else if (heliHit(v, v.pos.x, v.pos.y, v.pos.z, v.yaw)) { v.pos.set(nx, Math.max(nY, v.pos.y + 2 * dt), nz); v.yaw = ny; v.vel.set(nvx * 0.96, 0, nvz * 0.96); }   // зацепились — вытаскиваем вверх
  else {
    const imp = Math.hypot(nvx, nvz) + Math.max(0, -v.vy);
    if (imp > 3 && B.t > (v.hitT2 || 0)) { v.hitT2 = B.t + 0.35; clank(v.pos); vehDamage(v, (imp - 2) * (hit === 'tree' ? 13 : 22), '', null); if (me && v.alive) { SHAKE.a += 0.06; feed(hit === 'tree' ? 'Зацепили деревья!' : 'Столкновение!', 'bad'); } if (!v.alive) return; }
    v.vel.set(-nvx * 0.3, 0, -nvz * 0.3); v.vy = Math.max(v.vy, 0.6); v.yr *= -0.3;
  }
  vf = v.vel.x * -Math.sin(v.yaw) + v.vel.z * -Math.cos(v.yaw); v.sp = vf; v.vl = vl;
  // --- наклоны: нос вниз при разгоне, крен в разворот
  const kv = clamp(Math.abs(vf) / 14, 0, 1), tp = clamp(-acc * 0.028 - vf * 0.0028, -0.36, 0.3), tr = clamp(v.yr * (0.1 + 0.42 * kv), -0.6, 0.6);
  v.pitch += (tp - v.pitch) * Math.min(1, dt * 2.6); v.roll += (tr - v.roll) * Math.min(1, dt * 2.6);
  const wob = 0.004 + (S0.whl < 0.35 || v.hp < K.hp * 0.3 ? 0.02 : 0); v.pitch += (SS.vnoise(B.t * 1.1, 3) - 0.5) * wob; v.roll += (SS.vnoise(B.t * 0.9, 9) - 0.5) * wob;
  // --- земля
  const g2 = heliGnd(v.pos.x, v.pos.z); v.alt = Math.max(0, v.pos.y - g2);
  if (v.pos.y <= g2 + 0.05 && v.vy <= 0.2) {
    const vs = -v.vy, hs = Math.hypot(v.vel.x, v.vel.z), sl = Math.hypot(terrainH(v.pos.x + 2, v.pos.z) - terrainH(v.pos.x - 2, v.pos.z), terrainH(v.pos.x, v.pos.z + 2) - terrainH(v.pos.x, v.pos.z - 2)) / 4;
    const dmg = Math.max(0, vs - 3.6) * 120 + Math.max(0, hs - 9) * 22 + (sl > 0.55 ? 60 : 0);
    v.pos.y = g2; v.land = true; v.vy = 0; v.alt = 0;
    if (dmg > 5) { clank(v.pos); SHAKE.a += 0.08; vehDamage(v, dmg, '', null); if (me && v.alive) feed('Жёсткая посадка!', 'bad'); }
    else if (me) feed('Касание. Посадка', 'me');
    if (!v.alive) return;
  }
  heliPose(v); if (me) heliAlert(v);
  // --- пыль под винтом
  if (v.alt < 13 && v.rot > 0.6 && (v.smT -= dt) <= 0) {
    v.smT = 0.09; const a = Math.random() * TAU, r = 4 + Math.random() * 4, wt = g2 < -0.9; _v.set(v.pos.x + Math.cos(a) * r, g2 + 0.3, v.pos.z + Math.sin(a) * r);
    SS.fxPuff(_v, wt ? 0xcfd8dc : 0x9a8a68, 0.8, 3.6, 1.6, _v2.set(Math.cos(a) * 8, 0.7, Math.sin(a) * 8), 0.42 * (1 - v.alt / 14), 0, 0, 0);
  }
  heliGuns(v, dt);
}
// пополнение и ремонт — на своей площадке
function heliBase(v, dt) {
  if (Math.hypot(v.pos.x - v.home.pos.x, v.pos.z - v.home.pos.z) > 45) return;
  const K = v.K, full = () => v.nar >= K.nar && v.upk >= K.upk && v.g30 >= K.g30 && v.hp >= K.hp && v.am.kordv >= AMMO0.kordv, was = full(); if (was) return;
  v.rfA = (v.rfA || 0) + dt; if (v.rfA > 0.35) { v.rfA = 0; v.nar = Math.min(K.nar, v.nar + 2); v.g30 = Math.min(K.g30, v.g30 + 8); v.upk = Math.min(K.upk, v.upk + 12); v.am.kordv = Math.min(AMMO0.kordv, v.am.kordv + 25); }
  v.hp = Math.min(K.hp, v.hp + K.hp * 0.035 * dt); for (const s in v.sys) v.sys[s] = Math.min(1, v.sys[s] + 0.06 * dt); v.fire = 0;
  if (B.veh && B.veh.v === v) { if (!v.rfMsg) { v.rfMsg = true; feed('Площадка: ремонт и пополнение боекомплекта…', 'me'); } if (full()) { v.rfMsg = false; feed('Вертолёт готов: ракеты и снаряды полные', 'me'); } }
}
/* --- вооружение лётчика: УПК-23 (кнопка огня) и НАР С-8 --- */
let UPKR = null;
const upkRf = () => UPKR || (UPKR = Object.assign({}, W_('2a42'), { id: 'upk23', name: 'УПК-23', full: 'Пушечные контейнеры УПК-23-250', mv: 715, bc: 0.32, g: 184 }));
let G30R = null;
const g30Rf = () => G30R || (G30R = Object.assign({}, W_('2a42'), { id: 'gsh30', name: 'ГШ-30К', full: 'Двуствольная пушка ГШ-30К', mv: 940, bc: 0.45, g: 390 }));
// выбор оружия лётчика: «ОГОНЬ» стреляет тем, что выбрано
const HGUN = { 30: ['30 ММ', 'ГШ-30 — 30 мм фугасные: техника и группы пехоты'], 23: ['23 ММ', 'УПК-23 — частый огонь по пехоте'], nar: ['НАР', 'НАР С-8 — держите «ОГОНЬ», ракеты идут в центр прицела'] };
const hLeft = (v, w) => (w === 'nar' ? v.nar : w === '23' ? v.upk : v.g30);
function hgunSync() { const v = B.veh && B.veh.v, t = $('hgunTxt'); if (t && v && v.K.air) t.textContent = HGUN[v.hgun][0]; }
HOOK.heliGunBtn = function () {
  if (!B.active || !B.veh || !B.veh.v.K.air || B.veh.seat !== 'drive') return false; const v = B.veh.v, L = ['30', '23', 'nar'];
  for (let i = 1; i <= 3; i++) { const w = L[(L.indexOf(v.hgun) + i) % 3]; if (hLeft(v, w) > 0 || i === 3) { v.hgun = w; break; } }
  v.narQ = 0; hgunSync(); SS.sfx('click', 0.7); if (HOOK.toast) HOOK.toast(HGUN[v.hgun][1]); return true;
};
// точка прицеливания — куда смотрит центр экрана; оружие доворачивает в пределах ±30° от носа
function heliAim(v) {
  const A = v.aim, d = new V3(0, 0, -1).applyQuaternion(camera.quaternion), o = camera.position; let D = 0;
  const skip = PIT.v === v ? 8 : v.K.camD + 4; for (D = skip; D < 1500; D += D < 300 ? 5 : 12) { const x = o.x + d.x * D, y = o.y + d.y * D, z = o.z + d.z * D; if (y <= terrainH(x, z)) break; }
  if (D < 1500) { let a = D - (D <= 300 ? 5 : 12), b = D; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (o.y + d.y * m <= terrainH(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } D = b; }
  // стена, боец или машина на линии прицела ближе земли
  _vs0.copy(o).addScaledVector(d, skip); _vs1.copy(o).addScaledVector(d, D); const st = staticHit(_vs0, _vs1); if (st != null) { D = skip + (D - skip) * st; _vs1.copy(o).addScaledVector(d, D); }
  A.veh = null; const vh = vehSeg(_vs0, _vs1, v); if (vh) { D = skip + (D - skip) * vh.t; A.veh = vh.v; }
  // дальномер: боец у самого перекрестия — дальность до него, а не до земли за ним
  else for (const u of units) { if (!u.alive || u.down || u.veh || u.team === PL.team) continue; const ux = u.pos.x - o.x, uy = u.pos.y + 0.9 - o.y, uz = u.pos.z - o.z, L = ux * d.x + uy * d.y + uz * d.z; if (L < skip || L > D + 2) continue; const q = ux * ux + uy * uy + uz * uz - L * L; if (q < 1.2 + L * L * 0.00001) D = Math.min(D, L); }
  A.pt.copy(o).addScaledVector(d, D); const to = _v3.copy(A.pt).sub(v.pos); A.D = to.length();
  const ya = Math.abs(angDiff(faceYaw(to.x, to.z), v.yaw)), pt = Math.atan2(to.y, Math.hypot(to.x, to.z)); A.ok = ya < 0.55 && pt > -1.0 && pt < 0.5;
  return A;
}
const NAR_MAX = 1100;
const heliPt = (v, x, y, z) => { v.g.updateMatrixWorld(true); return v.g.localToWorld(new V3(x, y, z)); };
function heliSalvo(v) {
  if (B.veh.seat !== 'drive') { feed('Ракеты пускает лётчик', 'bad'); return; }
  if (v.land) { feed('Пуск ракет — только в воздухе', 'bad'); return; }
  if (v.nar <= 0) { feed('НАР: пусто — сядьте на свою площадку для пополнения', 'bad'); return; }
  v.narQ = Math.min(v.nar, v.narQ + 6, 12);
}
function heliGuns(v, dt) {
  if (!B.veh || B.veh.v !== v || B.veh.seat !== 'drive' || !PL.alive) { v.narQ = 0; return; }
  const live = !B.match || B.match.phase === 'live', held = live && SS.held && SS.held(), nar = held && v.hgun === 'nar' && !v.land, gun = held && v.hgun !== 'nar', wn = v.narQ > 0 || nar;
  v.upkT -= dt; v.narT -= dt;
  if (held && v.hgun === 'nar' && v.land && B.t > (v.okT || 0)) { v.okT = B.t + 2.5; feed('Пуск ракет — только в воздухе', 'bad'); }
  if (!gun && !wn) return;
  if (!(gun && v.upkT <= 0) && !(wn && v.narT <= 0)) return;
  const A = heliAim(v);
  if (!A.ok) { if (B.t > (v.okT || 0)) { v.okT = B.t + 2.5; if (HOOK.toast) HOOK.toast(v.land ? 'Цель вне сектора обстрела' : 'Нос доворачивается на прицел…'); } return; }
  if (wn && v.narT <= 0) {
    if (v.nar <= 0) { v.narT = 1.5; v.narQ = 0; SS.sfx('click', 0.5); feed('НАР пусты — пополнение на площадке', 'bad'); return; }
    v.narT = 0.1; if (v.narQ > 0) v.narQ--; v.nar--; v.pod = -v.pod;
    const o = heliPt(v, v.pod * 2.05, 1.32, -1.3); launchRocket(o, narDir(v, o, A.pt), PL.team, true, null); Object.assign(rockets[rockets.length - 1], { selfV: v, lite: true }); if (v.nar <= 0) feed('НАР израсходованы — пополнение на площадке', 'bad'); 
  }
  if (gun && v.upkT <= 0) {
    const g30 = v.hgun === '30', left = hLeft(v, v.hgun);
    if (left <= 0) { v.upkT = 1.5; SS.sfx('click', 0.5); feed((g30 ? 'ГШ-30' : 'УПК-23') + ': пусто — смените оружие или сядьте на площадку', 'bad'); return; }
    v.upkT = 60 / (g30 ? 330 : 480); if (g30) v.g30--; else v.upk--; v.gs = -(v.gs || 1);
    const rf = g30 ? g30Rf() : upkRf(), o = g30 ? heliPt(v, 1.02, 1.05, -4.6) : heliPt(v, v.gs * 2.95, 1.08, -1.7), dir = shootDir(o, A.pt, rf, A.D, 0, g30 ? 2.2 : 3.2);
    SS.spawnBullet({ team: PL.team, player: true, rf, origin: o, dir, mv: rf.mv, tracer: S.tracers && (g30 || v.upk % 2) ? 0xff5a26 : 0, dt: 0.004 });
    flashFX(o, true); SS.sndShotFar(6, true, false); SHAKE.a += g30 ? 0.004 : 0.0025; PL.firedT = B.t; STATS.shots++;
  }
}
// Направление пуска НАР: ракета летит по дуге, поэтому подбираем угол по настоящей траектории — два прогона полёта и поправка на промах
const _nr = { p: new V3(), v: new V3(), t: 0 };
function narDir(v, o, pt) {
  const aim = pt.clone(), dir = new V3(), dx = pt.x - o.x, dz = pt.z - o.z, Dh = Math.hypot(dx, dz) || 1;
  for (let k = 0; k < 3; k++) {
    dir.subVectors(aim, o).normalize(); _nr.p.copy(o); _nr.v.copy(dir).multiplyScalar(117); _nr.t = 0; let y0 = o.y;
    for (let i = 0; i < 560; i++) { y0 = _nr.p.y; rocketStep(_nr, 0.008); if ((_nr.p.x - o.x) * dx + (_nr.p.z - o.z) * dz >= Dh * Dh) break; }
    const px = -dz / Dh, pz = dx / Dh, side = (_nr.p.x - o.x) * px + (_nr.p.z - o.z) * pz;   // снос ветром
    aim.y += clamp(pt.y - _nr.p.y, -60, 60); aim.x -= px * side; aim.z -= pz * side;
  }
  dir.subVectors(aim, o).normalize(); dir.x += gauss() * 0.0035; dir.y += gauss() * 0.0014; dir.z += gauss() * 0.0035; return dir.normalize();
}
// покинуть машину: на земле — обычный выход, в воздухе — прыжок с парашютом вторым нажатием
function heliExitReq() {
  const v = B.veh.v; if (v.land) { vehExit(); return true; }
  if (v.alt < 25) { feed('Сначала сядьте: держите «ВНИЗ». С парашютом — выше 25 м', 'bad'); return true; }
  if (!(B.veh.stopX && B.t - B.veh.stopX < 4)) { B.veh.stopX = B.t; feed('Покинуть вертолёт с парашютом? Нажмите ещё раз', 'bad'); return true; }
  const h = v.alt, x = v.pos.x, z = v.pos.z, s = Math.cos(v.yaw), c = Math.sin(v.yaw);
  vehExit(true); P.x = x - s * 3; P.z = z + c * 3; P.jy = Math.max(1, h - 2); P.vy = 0; HOOK.chute = true;
  if (!B.pchute) { B.pchute = new THREE.Mesh(chuteGeo, chuteMat); scene.add(B.pchute); }
  feed('Прыжок! Вертолёт сядет сам', 'me'); return true;
}
function heliCam(v, cam, dt) {
  const K = v.K, dy = v.noseT > 0 ? 0 : angDiff(v.yaw, v.lastYaw); v.lastYaw = v.yaw; P.yaw += dy;
  const own = B.veh.camY == null ? P.yaw : B.veh.camY + dy; if (Math.abs(angDiff(P.yaw, own)) > 1e-4) B.veh.lookT = B.t;
  if (B.t - (B.veh.lookT || 0) > 2.2 && Math.abs(v.sp) > 6 && !(SS.held && SS.held())) P.yaw += angDiff(v.yaw, P.yaw) * Math.min(1, dt * 1.2);
  B.veh.camY = P.yaw; P.pitch = clamp(P.pitch, -1.15, 0.4);
  const pc = P.pitch, d = K.camD, cy = Math.cos(pc), x = v.pos.x + Math.sin(P.yaw) * cy * d, z = v.pos.z + Math.cos(P.yaw) * cy * d;
  const y = Math.max(v.pos.y + K.camH - Math.sin(pc) * d, terrainH(x, z) + 0.8);
  cam.position.set(x, y, z); cam.rotation.set(pc, P.yaw, v.roll * 0.12); return 'tp';
}
/* --- вид из кабины: лётчик и стрелок сидят внутри, снаружи — прежняя камера; кнопка «ВИД» / клавиша V --- */
const PIT = { u: null, v: null, m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), vel: new V3(), acc: new V3() }, PITG = {};
const pitWant = (v) => S.heliIn !== false && !!SS.COCKPIT && (B.veh.seat === 'drive' || AIM.mode === 'hip');
// крыша носа над кабиной вырезается: иначе она проходит сквозь приборную доску
function pitBody(v, seat) {
  const key = v.team + seat; if (PITG[key]) return PITG[key];
  const G0 = vehGeo('heli', v.team).body, n = G0.attributes.position.count, P0 = G0.attributes.position.array, keep = [], za = seat === 'gun' ? -5.5 : -3.6, zb = seat === 'gun' ? -3.6 : -2.2, ym = seat === 'gun' ? 1.9 : 2.15;
  for (let t = 0; t < n; t += 3) { let cut = true; for (let k = 0; k < 3; k++) { const z = P0[(t + k) * 3 + 2], y = P0[(t + k) * 3 + 1]; if (y < ym || (Math.abs(z - za) > 0.01 && Math.abs(z - zb) > 0.01)) cut = false; } if (!cut) keep.push(t, t + 1, t + 2); }
  const g = new THREE.BufferGeometry(); for (const a in G0.attributes) { const A = G0.attributes[a], w = A.itemSize, out = new Float32Array(keep.length * w); keep.forEach((i, j) => { for (let k = 0; k < w; k++) out[j * w + k] = A.array[i * w + k]; }); g.setAttribute(a, new THREE.BufferAttribute(out, w)); }
  g.boundingSphere = G0.boundingSphere ? G0.boundingSphere.clone() : null; if (!g.boundingSphere) g.computeBoundingSphere(); return (PITG[key] = g);
}
function pitHide() {
  if (!PIT.v) return; const v = PIT.v; if (PIT.u.g.parent) PIT.u.g.parent.remove(PIT.u.g);
  v.body.geometry = vehGeo('heli', v.team).body; if (v.tur.userData.m) v.tur.userData.m.visible = true; PIT.v = null; PIT.u = null; document.body.classList.remove('pit');
}
function pitShow(v) {
  const seat = B.veh.seat; if (PIT.v === v && PIT.u.seat === seat) return PIT.u;
  pitHide(); const u = PIT.u = SS.COCKPIT.get(seat); PIT.v = v; v.hull.add(u.g); v.body.geometry = pitBody(v, seat); PIT.vel.copy(v.vel).setY(v.vy || 0); PIT.acc.set(0, 0, 0); document.body.classList.add('pit'); return u;
}
function pitCam(v, cam, dt) {
  const u = pitShow(v), pilot = B.veh.seat === 'drive', A = PIT.acc;
  if (pilot) {
    const dy = v.noseT > 0 ? 0 : angDiff(v.yaw, v.lastYaw); v.lastYaw = v.yaw; P.yaw += dy;
    const own = B.veh.camY == null ? P.yaw : B.veh.camY + dy; if (Math.abs(angDiff(P.yaw, own)) > 1e-4) B.veh.lookT = B.t;
    if (B.t - (B.veh.lookT || 0) > 1.8 && Math.abs(v.sp) > 6 && !(SS.held && SS.held())) P.yaw += angDiff(v.yaw, P.yaw) * Math.min(1, dt * 1.6);
    P.pitch = clamp(P.pitch, -1.1, 0.75);
  }
  const rel = clamp(angDiff(P.yaw, v.yaw), pilot ? -2.3 : -1.9, pilot ? 2.3 : 1.9); P.yaw = v.yaw + rel; B.veh.camY = P.yaw;
  // перегрузки: голову отводит от разгона и толчков
  if (dt > 1e-4) { _v.copy(v.vel).setY(v.vy || 0); const k = Math.min(1, dt * 6); A.x += (clamp((_v.x - PIT.vel.x) / dt, -15, 15) - A.x) * k; A.y += (clamp((_v.y - PIT.vel.y) / dt, -15, 15) - A.y) * k; A.z += (clamp((_v.z - PIT.vel.z) / dt, -15, 15) - A.z) * k; PIT.vel.copy(_v); }
  const c = Math.cos(v.yaw), s0 = Math.sin(v.yaw), h = SS.COCKPIT.head(u, A.x * c - A.z * s0, A.y, A.x * s0 + A.z * c, dt, v.land ? v.rot * 0.0015 : 0.0022 + clamp(Math.abs(v.sp) / 60, 0, 1) * 0.0015);
  // голова наклоняется к борту, когда смотрят вбок и вниз
  const side = clamp(-rel / 1.2, -1, 1), dn = clamp(-P.pitch / 0.8, 0, 1) * Math.abs(side);
  v.g.updateMatrixWorld(true);
  cam.position.set(u.eye[0] + h[0] + side * (0.1 + 0.1 * dn), u.eye[1] + h[1] + dn * 0.03, u.eye[2] + h[2]).applyMatrix4(v.hull.matrixWorld);
  if (pilot) {   // взгляд наполовину следует за наклонами машины: видно, как кабина кренится
    PIT.e.set(v.pitch * 0.45, v.yaw, v.roll * 0.5); cam.quaternion.setFromEuler(PIT.e); PIT.e.set(P.pitch, rel, 0); cam.quaternion.multiply(PIT.q.setFromEuler(PIT.e));
  }
  const W = SS.WEATHER[S.weather], d = pilot ? v.crew.gun : v.crew.drive;
  SS.COCKPIT.tick(u, { sp: v.sp, vy: v.vy || 0, alt: v.alt, rot: v.rot, yaw: v.yaw, pitch: v.pitch, roll: v.roll, eng: v.sys.eng, whl: v.sys.whl, hp: Math.max(0, v.hp / v.K.hp), thr: B.veh.thr || 0, str: B.veh.str || 0, vz: B.veh.vz || 0, nar: v.nar, upk: v.upk, g30: v.g30, am: pilot ? 0 : SS.curTur().ammo, fire: !!v.fire, land: v.land, mate: !!(d && d.alive), gy: rel, gp: P.pitch, night: !!(W && W.night), mm: MM }, dt);
  return pilot ? 'tp' : 'fp';
}
HOOK.viewBtn = function () {
  if (!B.active || !B.veh || !B.veh.v.K.air) return false; S.heliIn = S.heliIn === false; if (SS.save) SS.save();
  feed(S.heliIn ? 'Вид из кабины' : 'Вид снаружи', 'me'); SS.sfx && SS.sfx('click', 0.5); return true;
};
// шум вертолёта слышно далеко: противник в 600 м знает о нём и бьёт из всего; гранатомётчики ловят на малой скорости
function heliAlert(v) {
  if (B.t < (v.alT || 0)) return; v.alT = B.t + 1.2; const who = v.crew.drive || v.crew.gun; if (!who || (B.match && B.match.phase !== 'live')) return;
  const eye = _v.set(v.pos.x, v.pos.y + 1.5, v.pos.z).clone(); let n = 0;
  for (const u of units) {
    if (n >= 8 || !u.alive || u.down || u.team === v.team || u.surrendered || (u.veh && u.seat !== 'gun') || Math.random() < 0.4) continue;
    const d = Math.hypot(u.pos.x - v.pos.x, u.pos.z - v.pos.z); if (d > (B.t - (PL.firedT || -99) < 4 ? 650 : 420) || !los(eyeOf(u, _v2).clone(), eye, u.veh, v)) continue;
    know(u, who, 1.1); n++;
  }
}
function heliDead(v) { v.disc.visible = v.tdisc.visible = false; if (!v.land) { v.vy = Math.min(v.vy, 1); v.spin = (Math.random() < 0.5 ? -1 : 1) * rnd(2, 3.5); } }
// сбитая машина падает, вращаясь, и взрывается о землю
function heliFall(v, dt) {
  v.vy -= 8.5 * dt; v.yaw += v.spin * dt; v.pitch += (-0.5 - v.pitch) * dt * 0.7; v.roll += v.spin * 0.12 * dt; v.rotA += 9 * dt; v.rotor.rotation.y = v.rotA;
  v.pos.y += v.vy * dt; const g = heliGnd(v.pos.x, v.pos.z);
  if ((v.fsT = (v.fsT || 0) - dt) <= 0) { v.fsT = 0.05; SS.fxPuff(_v.set(v.pos.x, v.pos.y + 2, v.pos.z), 0x1c1916, 1, 4.5, 3, _v2.set(gauss(), 1.5, gauss()), 0.8, 0, 0, 0); SS.fxGlow(_v.set(v.pos.x + gauss(), v.pos.y + 2, v.pos.z + gauss()), 0xff7a2a, 1.4, 2.4, 0.3, null, 1, 0, 0, 6); }
  if (v.pos.y <= g) { v.pos.y = g - 0.3; v.land = true; const c = v.pos.clone(); c.y += 0.6; explode(c, 2.4, { by: '', owner: null, ground: true }); if (fires.length < 14) fires.push({ pos: c, t: 45, acc: 0 }); }
  heliPose(v);
}
const txt = (e, t) => { if (e && e.textContent !== t) e.textContent = t; };   // не трогаем страницу, если надпись прежняя
function heliHud(v) {
  const gun = B.veh.seat === 'gun', S0 = v.sys, k = Math.max(0, v.hp / v.K.hp), gn = v.crew.gun && v.crew.gun !== PL, dr = v.crew.drive && v.crew.drive !== PL, bad = [];
  { const e = $('bAtgm'); if (e) { e.hidden = gun; const t = $('atgmTxt'); txt(t, 'НАР ' + v.nar); e.disabled = !(v.nar > 0); } }
  txt($('vehName'), v.K.short + ' · ' + (gun ? 'СТРЕЛОК · ' + (dr ? 'лётчик есть' : 'автопилот садится') : 'ЛЁТЧИК · ' + (gn ? 'стрелок есть' : 'без стрелка')) + (v.pass.length ? ' · десант ' + v.pass.length + '/' + v.K.cap : ''));
  if (S0.eng <= 0) bad.push('ОТКАЗ ДВИГАТЕЛЕЙ — САДИТЕСЬ'); else if (S0.eng < 0.5) bad.push('двигатель повреждён');
  if (S0.whl < 0.35) bad.push('РУЛЕВОЙ ВИНТ'); if (v.fire) bad.push('ПОЖАР');
  txt($('vehInfo'), (v.land ? (v.rot < HELI_UP ? 'винт ' + Math.round(v.rot * 100) + '%' : 'готов к взлёту') : Math.round(Math.abs(v.sp) * 3.6) + ' км/ч · высота ' + Math.round(v.alt) + ' м') + (gun ? '' : ' · 30 мм ' + v.g30 + ' · 23 мм ' + v.upk) + (bad.length ? ' · ' + bad.join(' · ') : k < 0.5 ? ' · повреждён' : ''));
  const f = $('vehHp'); f.style.transform = 'scaleX(' + k.toFixed(3) + ')'; f.style.background = k < 0.25 ? '#ff7a5c' : k < 0.5 ? '#f2c94c' : '#9fdc7a';
}
// прицел лётчика и указатель на свой вертолёт, пока им не воспользовались
function heliOverlay(o, W, H, D) {
  if (B.veh && B.veh.v.K.air && B.veh.seat === 'drive') {
    const v = B.veh.v; if ((v.oaT = (v.oaT || 0) - 1) <= 0) { v.oaT = 4; heliAim(v); }
    const c = v.aim.ok ? 'rgba(140,255,150,.95)' : 'rgba(255,190,90,.75)', x = W / 2, y = H / 2, r = 15 * D;
    o.save(); o.strokeStyle = 'rgba(0,0,0,.45)'; for (const w of [3.4, 1.5]) { o.lineWidth = w * D; if (w < 2) o.strokeStyle = c; o.beginPath(); o.arc(x, y, r, 0, TAU); for (const a of [0, 1, 2, 3]) { const q = a * Math.PI / 2; o.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); o.lineTo(x + Math.cos(q) * r * 1.6, y + Math.sin(q) * r * 1.6); } o.stroke(); }
    o.fillStyle = c; o.beginPath(); o.arc(x, y, 1.6 * D, 0, TAU); o.fill(); o.font = '600 ' + 10 * D + 'px sans-serif'; o.textAlign = 'left'; o.shadowColor = '#000'; o.shadowBlur = 3 * D;
    o.fillText(v.aim.D < 1480 ? Math.round(v.aim.D) + ' м' : '—', x + r * 1.8, y + 4 * D);
    o.textAlign = 'right'; o.fillText(v.land ? 'НА ЗЕМЛЕ' : 'H ' + Math.round(v.alt), x - r * 1.8, y + 4 * D);
    if (!v.land) o.fillText(Math.round(Math.abs(v.sp) * 3.6) + ' км/ч', x - r * 1.8, y + 17 * D);
    o.textAlign = 'left'; { const n = hLeft(v, v.hgun); if (!(n > 0)) o.fillStyle = '#ff6b52'; o.fillText(HGUN[v.hgun][0] + ' ' + n, x + r * 1.8, y + 17 * D); }
    if (v.hgun === 'nar' || v.narQ > 0) { o.strokeStyle = c; o.setLineDash([5 * D, 4 * D]); o.lineWidth = 1.2 * D; o.beginPath(); o.arc(x, y, r * 1.45, 0, TAU); o.stroke(); o.setLineDash([]); if (v.aim.D > NAR_MAX) { o.fillStyle = '#ffbe5a'; o.textAlign = 'center'; o.fillText('ДАЛЕКО ДЛЯ НАР', x, y + r * 1.45 + 14 * D); } }
    o.restore(); techMarks(o, W, H, D, camera.position, 1000, v); return;
  }
  if (B.veh && B.veh.v.K.air && PL.alive && AIM.mode === 'hip') techMarks(o, W, H, D, camera.position, 1000, B.veh.v);
  if (B.veh || !PL.alive) return;
  const v = VEH.find((q) => q.K.air && q.alive && q.team === PL.team && !q.used); if (!v || B.t > 90) return;
  const L = Math.hypot(v.pos.x - P.x, v.pos.z - P.z), p = toScreen(_v.set(v.pos.x, v.pos.y + 5.2, v.pos.z), W, H); if (!p || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H || AIM.mode !== 'hip') return;
  o.save(); o.font = '700 ' + 10 * D + 'px sans-serif'; o.textAlign = 'center'; o.shadowColor = '#000'; o.shadowBlur = 4 * D; o.fillStyle = '#8fd0ff'; o.fillText('ВЕРТОЛЁТ · ' + Math.round(L) + ' м', p[0], p[1]); o.restore();
}
function heliSound(v, bd) {
  if (!S.sound) return; engStart(); if (!ENG.on) return;
  const mine = B.veh && B.veh.v === v, t = ENG.AC.currentTime, r = v.rot, load = mine ? Math.abs(B.veh.vz || 0) * 0.5 + Math.abs(B.veh.thr || 0) * 0.3 : 0.3;
  ENG.o1.frequency.setTargetAtTime(6 + r * 13 + load, t, 0.1); ENG.o2.frequency.setTargetAtTime(40 + r * 62 + load * 6, t, 0.1); ENG.f.frequency.setTargetAtTime((170 + r * 420 + load * 160) * (PIT.v === v ? 0.55 : 1), t, 0.15);   // в кабине — глухой гул
  ENG.g.gain.setTargetAtTime((mine ? 0.11 : 0.2 * clamp(30 / (bd + 15), 0, 1)) * (0.25 + r * 0.8 + load * 0.12), t, 0.15);
}
// ровная свободная площадка рядом с игроком
function heliPlace(p, yaw) {
  const K = VK.heli, tmp = { K, team: PL.team, pos: p }; let best = null;
  for (let r = 20; r <= 90 && !best; r += 7) for (let i = 0; i < 16; i++) {
    const a = yaw + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * TAU / 16, x = p.x - Math.sin(a) * r, z = p.z - Math.cos(a) * r, y = terrainH(x, z);
    if (y < 0 || Math.abs(x) > 660 || z > 530 || z < -2260 || inForest({ x, z }) || (B.match && !inArena({ x, z }, 12))) continue;
    let ok = true; for (let k = 0; k < 8 && ok; k++) { const b = k / 8 * TAU; if (Math.abs(terrainH(x + Math.cos(b) * 5, z + Math.sin(b) * 5) - y) > 0.9) ok = false; }
    if (!ok || inTrench(_v.set(x, y, z)) || vehBlocked(tmp, x, z, yaw)) continue;
    _vs0.set(x - 9, y + 3.95, z); _vs1.set(x + 9, y + 3.95, z); if (SS.obstHit(_vs0, _vs1) != null || staticHit(_vs0, _vs1) != null) continue;
    _vs0.set(x, y + 3.95, z - 9); _vs1.set(x, y + 3.95, z + 10); if (SS.obstHit(_vs0, _vs1) != null || staticHit(_vs0, _vs1) != null) continue;
    if (VEH.some((o) => Math.hypot(o.pos.x - x, o.pos.z - z) < 13)) continue;
    best = [x, y, z]; break;
  }
  if (!best) return null;
  const v = vehMake('heli', PL.team, new V3(best[0], best[1], best[2]), yaw); vehCrewAdd(v, 'gun'); return v;
}
function heliPlaceAdv() { const b = B.wm && B.wm[B.side]; if (!b || PL.robot) return; const e = B.wm[enemyTeam(B.side)], v = heliPlace(new V3(b[0], 0, b[1]), faceYaw(e[0] - b[0], e[1] - b[1])); if (v) { v.slot = 3; feed('На базе ' + v.K.name + ' — ваш вертолёт', 'me'); } }
// --- такт ---
// ремкомплект мехвода: ремонт своей машины рядом (6 с)
HOOK.repair = function () {
  if (!B.active || !PL.alive || PL.downed) return;
  if (B.veh) { feed('Ремонт — снаружи: выйдите из машины', 'bad'); return; }
  const v = VEH.filter((q) => q.alive && q.team === PL.team && Math.hypot(q.pos.x - PL.pos.x, q.pos.z - PL.pos.z) < q.K.len / 2 + 3.5).sort((a, b) => a.hp / a.K.hp - b.hp / b.K.hp)[0];
  if (!v) { feed('Рядом нет своей машины (подойдите вплотную)', 'bad'); return; }
  if (v.hp >= v.K.hp * 0.98 && Object.values(v.sys).every((x) => x > 0.95) && !v.fire) { feed(v.K.name + ' исправен', 'me'); return; }
  if (Math.abs(v.sp) > 0.5) { feed('Машина движется', 'bad'); return; }
  const go = () => { if (!PL.alive || !v.alive) return; v.hp = Math.min(v.K.hp, v.hp + v.K.hp * 0.3); for (const k in v.sys) v.sys[k] = Math.min(1, v.sys[k] + 0.5); v.fire = 0; feed('Ремонт: ' + v.K.name + ' — ' + Math.round(v.hp / v.K.hp * 100) + '%', 'me'); SS.sfx('click', 0.6); };
  const T = S.role === 'driver' ? 6 : 11;
  if (SS.startAction && SS.startAction('bandage', T, go, 0.95)) feed('Ремонтируете ' + v.K.name + '… (' + T + ' с' + (S.role === 'driver' ? '' : ', без ремкомплекта дольше') + ')', 'me'); else go();
};
// буксир: своя подбитая или брошенная машина — на трос и на базу, там ремонтники восстановят
function towCand() {
  if (!B.veh || B.veh.seat !== 'drive') return null;
  const me = B.veh.v; if (me.K.air) return null;
  return VEH.find((v) => v !== me && v.alive && !v.K.air && v.team === PL.team && !v.towBy && (v.sys.eng < 0.35 || v.sys.whl < 0.35 || !(v.crew.drive && v.crew.drive.alive)) && Math.hypot(v.pos.x - me.pos.x, v.pos.z - me.pos.z) < (me.K.len + v.K.len) / 2 + 6) || null;
}
HOOK.towBtn = function () {
  if (B.tow) { B.tow.v.towBy = null; feed('Трос отцеплен: ' + B.tow.v.K.name, 'me'); B.tow = null; return; }
  const v = towCand(); if (!v) { feed('Буксир: подъедьте вплотную к подбитой своей машине', 'bad'); return; }
  const me = B.veh.v; v.towBy = me; B.tow = { v, L: (me.K.len + v.K.len) / 2 + 2.5 };
  feed('Трос закреплён: ' + v.K.name + ' на буксире. Тяните на базу — там починят. Скорость ограничена', 'me');
};
// видимый трос: цилиндр между кормой тягача и носом буксируемой
let towMesh = null;
function towRope() {
  const T = B.tow, me = B.veh && B.veh.v;
  if (!T || !me) { if (towMesh) towMesh.visible = false; return; }
  if (!towMesh) { towMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), new THREE.MeshLambertMaterial({ color: 0x2b2a26 })); towMesh.frustumCulled = false; }
  if (towMesh.parent !== scene) scene.add(towMesh);
  const end = (v, s) => new V3(v.pos.x - Math.sin(v.yaw) * v.K.len * 0.48 * s, v.pos.y + 0.75, v.pos.z - Math.cos(v.yaw) * v.K.len * 0.48 * s);
  const a = end(me, -1), b = end(T.v, 1), d = b.clone().sub(a), L = d.length() || 1;
  towMesh.visible = true; towMesh.position.copy(a).addScaledVector(d, 0.5); towMesh.scale.set(1, L, 1); towMesh.quaternion.setFromUnitVectors(_v.set(0, 1, 0), d.divideScalar(L));
}
function towTick(dt) {
  const T = B.tow; if (!T) return;
  const v = T.v, me = B.veh && B.veh.seat === 'drive' ? B.veh.v : null;
  if (!me || !v.alive || !me.alive) { v.towBy = null; B.tow = null; if (v.alive) feed('Трос отцеплен', 'bad'); return; }
  const dx = v.pos.x - me.pos.x, dz = v.pos.z - me.pos.z, d = Math.hypot(dx, dz) || 1;
  if (d > T.L) { v.pos.x = me.pos.x + dx / d * T.L; v.pos.z = me.pos.z + dz / d * T.L; v.yaw += angDiff(faceYaw(-dx, -dz), v.yaw) * Math.min(1, dt * 3); }
  v.sp = 0; vehGround(v, Math.min(1, dt * 8));
  if (Math.abs(me.sp) > 7) me.sp = Math.sign(me.sp) * 7;
}
function vehTick(dt) {
  if (B.tow) towTick(dt);
  if (B.tow || (towMesh && towMesh.visible)) towRope();
  if (B.autoEnter && B.t > 0.6 && PL.alive && !B.veh) { const v = B.autoEnter; B.autoEnter = null; if (v.alive) { P.x = v.pos.x + 2; P.z = v.pos.z; PL.pos.set(P.x, terrainH(P.x, P.z), P.z); vehEnter(v, 'drive'); } }
  if (B.veh && B.veh.seat === 'drive') B.drvM = (B.drvM || 0) + Math.abs(B.veh.v.sp) * dt;
  if (!VEH.length && !B.veh) return;
  if (B.veh && (!PL.alive || PL.downed)) vehExit(true);
  if ((B.motT = (B.motT || 0) - dt) <= 0) { B.motT = 1; motorTick(); if (!B.match) campVehTick(); }
  if (VSQ.length) vsqTick();
  const live = !B.match || B.match.phase === 'live';
  for (const v of VEH.slice()) {
    if (!v.alive) {
      if (v.K.air && !v.land) heliFall(v, dt);
      if (B.t - v.deadT > 40 && v.g.parent) { vehRemove(v); if (ADVM()) v.respawn = true; }
      continue;
    }
    const pl = B.veh && B.veh.v === v, dr = v.crew.drive && v.crew.drive !== PL && v.crew.drive.alive ? v.crew.drive : null;
    if (pl && B.veh.stopX && v.holdT > B.t) { vehDrive(v, Math.abs(v.sp) > 0.4 ? -1 : 0, 0, dt); if (Math.abs(v.sp) < 1.2) { v.holdT = 0; vehExit(); } }
    else if (pl && B.veh.seat === 'drive') vehDrive(v, B.veh.thr, B.veh.str, dt);
    else if (pl && v.K.air) vehDrive(v, B.veh.thr, B.veh.str, dt);
    else if (pl && dr) {
      // игрок-наводчик командует водителем: джойстик — куда ехать; без команды — к указке (метке), иначе стоим
      if (Math.abs(B.veh.thr) + Math.abs(B.veh.str) > 0.08) { B.veh.cmdT = B.t; vehDrive(v, B.veh.thr, B.veh.str, dt); }
      else if (B.mark && B.mark.pos && B.t - (B.veh.cmdT || 0) > 1 && B.mark.t - 25 > B.veh.enterT) vehGo(v, B.mark.pos, dt, 10);
      else if (live && (ADVM() || v.opV) && B.t - (B.veh.cmdT || 0) > 4) vehAI(v, dt);   // без команд водитель выполняет задачу машины
      else vehDrive(v, 0, 0, dt);
    }
    else if (dr && live && (B.match || v.campV || v.opV) && !v.K.air) vehAI(v, dt);
    else { vehDrive(v, 0, 0, dt); if (!pl && !dr) { const k = Math.max(0, 1 - dt * 3); v.vel.x *= k; v.vel.z *= k; v.sp *= k; } }   // без водителя — на ручнике
    vehCrewSync(v);
    // горит: урон идёт, экипаж и десант покидают машину
    if (v.fire) {
      vehDamage(v, 14 * dt, '', null);
      if ((v.fsT = (v.fsT || 0) - dt) <= 0) { v.fsT = 0.12; SS.fxPuff(_v.set(v.pos.x, v.pos.y + 2.2, v.pos.z), 0x1c1916, 0.6, 3.2, 3, _v2.set(gauss() * 0.4, 2.2, gauss() * 0.4), 0.7, 0, 0, 0); SS.fxGlow(_v.set(v.pos.x + gauss() * 0.5, v.pos.y + 1.9, v.pos.z + gauss() * 0.5), 0xff7a2a, 0.5, 0.9, 0.25, null, 1, 0, 0, 6); }
      if (v.alive && !flying(v) && B.t - v.fire > 1.5) { let i = 0; for (const u of [v.crew.drive, v.crew.gun, ...v.pass]) if (u && u !== PL && u.alive) vehDismount(v, u, i++); v.crew.drive = v.crew.drive === PL ? PL : null; v.crew.gun = v.crew.gun === PL ? PL : null; v.pass.length = 0; }
    }
    if (v.hp < v.K.hp * 0.5 && (v.smT2 = (v.smT2 || 0) - dt) <= 0) { v.smT2 = v.hp < v.K.hp * 0.25 ? 0.15 : 0.4; const ez = v.K.eng === 'r' ? 0.32 : -0.32, bx = v.pos.x + Math.sin(v.yaw) * v.K.len * ez, bz = v.pos.z + Math.cos(v.yaw) * v.K.len * ez; SS.fxPuff(_v.set(bx, v.pos.y + v.K.boxes[0][1][1], bz), 0x2b2622, 0.5, 2.8, 2.5, _v2.set(gauss() * 0.3, 1.6, gauss() * 0.3), 0.6, 0, 0, 0); }
    if (ADVM()) {
      const base = baseV(v.team), atB = Math.hypot(v.pos.x - base.x, v.pos.z - base.z) < 35;
      if (atB) {   // ремонт и пополнение на базе
        if (v.hp < v.K.hp) v.hp = Math.min(v.K.hp, v.hp + v.K.hp * 0.03 * dt);
        for (const s in v.sys) v.sys[s] = Math.min(1, v.sys[s] + 0.04 * dt);
        v.fire = 0; for (const w of v.K.wpn) v.am[w] = Math.min(AMMO0[w], v.am[w] + AMMO0[w] * 0.05 * dt); if (v.K.atgm && v.atgm < v.K.atgm) { v.atgmR = (v.atgmR || 0) + dt; if (v.atgmR > 15) { v.atgmR = 0; v.atgm++; } }
        if ((v.smk || 0) < (v.K.smk || 0) && (v.smkR = (v.smkR || 0) + dt) > 8) { v.smkR = 0; v.smk++; }
      }
      const empty = !(B.veh && B.veh.v === v) && !Object.values(v.crew).some((u) => u && u.alive) && !v.pass.length;
      if (!v.crewed && !v.K.air && B.match && B.match.phase === 'live' && v.team === B.side && !v.plUsed && B.match.role !== 'driver' && (v.waitT = (v.waitT || 0) + dt) > 90 && PL.pos.distanceTo(v.pos) > 40) { v.crewed = true; feed(v.K.name + ' с базы: экипаж назначен, выдвигается', 'me'); }
      if (empty && v.crewed && Math.hypot(v.pos.x - base.x, v.pos.z - base.z) < 45 && (v.crewT += dt) > 20) { v.crewT = 0; vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun'); }
      if (empty && Math.hypot(v.pos.x - v.home.pos.x, v.pos.z - v.home.pos.z) > 60 && !friendNear(v.team, v.pos, 60)) { if ((v.idleT += dt) > 150) { vehRemove(v); v.respawn = true; v.respT = B.t; } } else v.idleT = 0;
    }
  }
  if (ADVM() && !VEH.some((v) => v.K.air && v.alive)) { if (B.heliT == null) B.heliT = B.t + VK.heli.respawn; if (B.t > B.heliT) { B.heliT = null; heliPlaceAdv(); } }
  if (ADVM()) for (const t of ['h', 'r']) for (const slot of [0, 1, 2]) {
    if (VEH.some((v) => v.team === t && v.slot === slot)) continue;
    const k = 'vr' + t + slot; if (B[k] == null) B[k] = B.t + VK[VSLOT[slot]].respawn;
    if (B.t > B[k]) { B[k] = null; const v = vehSpawn(VSLOT[slot], t, slot !== 1 || t !== B.side, slot); if (t === B.side) feed('На базе новая техника: ' + v.K.name, 'me'); }
  }
  if (B.veh) { const v = B.veh.v; seatPos(v, B.veh.seat, _v3); P.x = _v3.x; P.z = _v3.z; }
  else vehPush(P, 0.35);
  for (const u of units) if (u.alive && !u.veh && VEH.some((v) => Math.abs(v.pos.x - u.pos.x) < 5 && Math.abs(v.pos.z - u.pos.z) < 5)) vehPush(u.pos, 0.3);
  if ((B.engT = (B.engT || 0) - dt) <= 0) { B.engT = 0.1; engTick(); }
  if ((B.vhT = (B.vhT || 0) - dt) <= 0) { B.vhT = 0.2; vehHudTick(); }
}
function vehMM(c, X, Y) {
  for (const v of VEH) {
    const own = v.team === B.side, seen = own || Object.values(v.crew).some((u) => u && u !== PL && TK[B.side].has(u) && B.t - TK[B.side].get(u).t < 15);
    if (!seen) continue;
    const x = X(v.pos.x), y = Y(v.pos.z), big = v.K.mass > 10000;
    c.save(); c.translate(x, y); c.rotate(-v.yaw); c.fillStyle = !v.alive ? 'rgba(120,110,100,.8)' : own ? '#5aa2ff' : '#ff5a46';
    if (v.K.air) { c.strokeStyle = c.fillStyle; c.lineWidth = 2; c.beginPath(); c.moveTo(-6, -4); c.lineTo(6, 4); c.moveTo(-6, 4); c.lineTo(6, -4); c.stroke(); c.fillRect(-1.5, -5, 3, 14); c.restore(); continue; }
    const w = big ? 7 : 5, h = big ? 12 : 9; c.fillRect(-w / 2, -h / 2, w, h); c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(-1, -h / 2, 2, 3);
    if (v.pass.length && own) { c.fillStyle = '#fff'; c.fillRect(-1.5, 0, 3, 3); }
    c.restore();
    if (own && v.alive && B.mmSel === v) { c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.stroke(); }
    if (own && v.alive && v.cmd) { c.strokeStyle = 'rgba(93,255,122,.7)'; c.setLineDash([3, 3]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); c.lineTo(X(v.cmd.pos.x), Y(v.cmd.pos.z)); c.stroke(); c.setLineDash([]); }
  }
  c.strokeStyle = '#ffcf4a'; c.lineWidth = 1.5; for (const m of MINES) { if (!m.seen[B.side]) continue; const x = X(m.pos.x), y = Y(m.pos.z); c.beginPath(); c.moveTo(x - 3, y - 3); c.lineTo(x + 3, y + 3); c.moveTo(x + 3, y - 3); c.lineTo(x - 3, y + 3); c.stroke(); }
}
// значок «корпус и башня» для наводчика: куда смотрит башня относительно машины
function vehGunIcon(o, W, H, D) {
  if (!B.veh || B.veh.seat !== 'gun') return;
  const v = B.veh.v, x = W / 2 + 205 * D, y = 128 * D, s = D * 0.8;
  o.save(); o.translate(x, y); o.globalAlpha = 0.85;
  o.fillStyle = 'rgba(10,14,10,.55)'; o.beginPath(); o.arc(0, 0, 30 * s, 0, TAU); o.fill();
  o.strokeStyle = v.sys.whl < 0.5 ? '#ff7a5c' : '#9fdc7a'; o.lineWidth = 2 * s; const bl = v.K.mass > 10000 ? 20 : 15, bw = v.K.mass > 10000 ? 8 : 7;
  o.strokeRect(-bw * s, -bl * s, bw * 2 * s, bl * 2 * s);
  o.fillStyle = v.sys.eng < 0.5 ? '#ff7a5c' : 'rgba(159,220,122,.35)'; o.fillRect(-bw * s, (v.K.eng === 'r' ? bl - 8 : -bl) * s, bw * 2 * s, 8 * s);
  o.rotate(-v.tur.rotation.y); o.strokeStyle = v.sys.tur < 0.2 ? '#ff7a5c' : '#f2c94c'; o.lineWidth = 2.5 * s;
  o.beginPath(); o.arc(0, (v.K.turZ * 6) * s, 5 * s, 0, TAU); o.moveTo(0, (v.K.turZ * 6 - 5) * s); o.lineTo(0, (v.K.turZ * 6 - 24) * s); o.stroke();
  o.restore();
}

/* ================= ход боя ================= */
function clearBattle() {
  woundsReset(); droneClear(); PL.holes = 4; B.ammoRun = null; B.ammoVeh = null; B.stPush = null; B.stN = 0; B.stNK = null; B.stK = null; B.stT = null; B.stT0 = null; B.tow = null; if (towMesh) towMesh.visible = false; B.ammoT = 0; B.pows = 0; B.artAdj = null;
  mineClear(); opClear(); B.sapOn = false; PL.mines = null; PL.atm = 0;
  if (SS.dnStop) SS.dnStop();
  if (B.mBounds) { scene.remove(B.mBounds); B.mBounds = null; }
  if (B.match && B.match.rally) killRally(null);
  if (B.match && B.match.fob) killFob(null);
  clearBuilt(); PL.bags = null; vehWarm(); vehClear(); vehHudSync(false); ['vrh0', 'vrh1', 'vrr0', 'vrr1'].forEach((k) => { B[k] = null; });
  B.match = null; B.skill = null; B.mspots = null; document.body.classList.remove('match', 'adv'); if (MUI.dep) MUI.dep.hidden = true; if (MUI.give) MUI.give.hidden = true; if (MUI.sqr) MUI.sqr.hidden = true; { const e = $('bRally'); if (e) e.hidden = true; } { const e = $('bFob'); if (e) e.hidden = true; }
  ['kfeed', 'mpop', 'mdead', 'mboard', 'mcount', 'medge', 'bStrike'].forEach((id) => { const e = $(id); if (e) e.hidden = true; });
  units.forEach((u) => { if (u.laser) { scene.remove(u.laser.l); scene.remove(u.laser.dot); } if (u.chute) scene.remove(u.chute.mesh); });
  units.length = 0; squads.length = 0; smokers.length = 0; B.shells.length = 0;
  TK.h.clear(); TK.r.clear();
  rockets.forEach((r) => scene.remove(r.mesh)); rockets.length = 0;
  craters.forEach((c) => scene.remove(c)); craters.length = 0;
  debris.forEach((d) => scene.remove(d.g)); debris.length = 0;
  grenades.forEach((g) => scene.remove(g.mesh)); grenades.length = 0; fires.length = 0; fxL = 0;
  ptsMeshes.forEach((m) => scene.remove(m)); ptsMeshes.length = 0; B.pts = null; B.drag = null; { const pe = $('pts'); if (pe) pe.hidden = true; }
  for (let i = crates.length - 1; i >= 0; i--) if (crates[i].dyn) { scene.remove(crates[i].mesh); crates.splice(i, 1); }
  drops.forEach((d) => scene.remove(d.mesh)); drops.length = 0;
  smokes.length = 0; VSQ.length = 0;
  if (B.pchute) { scene.remove(B.pchute); B.pchute = null; }
  HOOK.chute = false;
  for (const k in PT) PT[k].mesh.count = 0;
  slots.front.concat(slots.rear).forEach((s) => { s.used = null; }); Object.values(POI).forEach((q) => q.spots.forEach((s) => { s.used = null; }));
  covers.forEach((cv) => cv.pts.h.concat(cv.pts.r).forEach((p) => { p.used = null; }));
  forestSpots.forEach((p) => { p.used = null; }); ROCKSP.h.concat(ROCKSP.r).forEach((p) => { p.used = null; });
  nests.forEach((n) => { n.crew = []; n.piv.visible = true; });
  for (let i = mortars.length - 1; i >= 0; i--) { const m = mortars[i]; if (m.dyn) { scene.remove(m.mesh); mortars.splice(i, 1); continue; } Object.assign(m, { crew: [], cool: rnd(8, 14), spread: 45, shots: 0, tgt: null, team: 'h', player: false, range: 0 }); }
  FL.on = false;
}
/* ================= СПЕЦОПЕРАЦИИ: короткие задания малой группы ================= */
// B.op — состояние задания: quiet — противник ещё не знает о группе, hush — свои не стреляют первыми
const OPX = [];   // временные объекты задания (дорога, мачта, склад, заряды)
function opClear() { for (const m of OPX) { scene.remove(m); if (m.userData.own) { m.geometry.dispose(); if (m.userData.tex) m.userData.tex.dispose(); } } OPX.length = 0; B.op = null; }
function opInit(cfg) {
  const def = OPS[cfg.id], role = def.roles[cfg.role] ? cfg.role : Object.keys(def.roles)[0], R0 = def.roles[role];
  B.op = { id: cfg.id, def, diff: clamp(cfg.diff | 0, 0, 2), role, quiet: !def.open, hush: !def.open, alarmT: 0, sus: 0, loss0: 0, cond: cfg.cond || 'std', run: cfg.run || null, stones: 5, side: [], log: [], R: { w: R0.w, gren: R0.gren || 0, kits: R0.kits || 2, rockets: R0.rockets || 0, text: R0.n, obj: def.name, need: 1, val: () => (B.op && B.op.won ? 1 : 0) } };
  B.skill = null; B.artLeft = 0;
}
const opMesh = (g, mat, x, z, yaw) => { const m = new THREE.Mesh(g, mat || lamV); m.position.set(x, terrainH(x, z), z); m.rotation.y = yaw || 0; m.castShadow = SHD; scene.add(m); OPX.push(m); return m; };
// окоп-ячейка со своей позицией для бойца
function opCell(x, z, ang, o) {
  const cv = pitCell(x, z, ang, Object.assign({ len: 2.4, wood: true }, o)), s = cv.pts.h[cv.pts.h.length >> 1]; s.pp = true; return s;
}
const opPut = (u, s) => { s.used = u; u.spot = s; u.slot = s; u.home = s; u.pos.copy(s.pos); u.yaw = u.aimYaw = s.yaw; };
function opSquad(list, name) { const g = { id: 'trio', team: 'h', name, members: list, order: 'hold', player: true, orderT: 0 }; list.forEach((u) => { u.squad = g; }); squads.push(g); PL.squad = g; return g; }
function opStart() {
  const O = B.op, R = O.R;
  B.loadout = R.w.map((id) => WIDX(SS.arMain(id))).filter((i) => i >= 0);
  RIFLES.forEach((r) => { TUR[r.id].mags = magDefault(r); TUR[r.id].ammo = r.mag; TUR[r.id].reserve = r.type === 'rocket' ? (r.atgm ? 4 : r.gl ? 8 : R.rockets) : null; });
  SS.selectRifle(B.loadout[0]); PL.kit = R.kits; PL.gren = R.gren; updateMedBtn(); updateGrenBtn(); $('bGren').hidden = !(PL.gren > 0); $('bArt').hidden = true; $('bSquad').hidden = false;
  B.alarm = true; O.mine = units.filter((u) => u.team === 'h'); O.n0 = O.mine.length + 1; O.r0 = units.filter((u) => u.team === 'r').length;
  if (O.cond === 'solo' && O.id !== 'storm') { for (const u of O.mine.slice()) if (!u.pilot && (O.id !== 'duel' || u !== O.spot)) removeUnit(u); O.mine = units.filter((u) => u.team === 'h'); O.n0 = O.mine.length + 1; if (PL.squad) PL.squad.members = PL.squad.members.filter((u) => units.includes(u)); PL.kit += 2; PL.gren += 2; updateMedBtn(); updateGrenBtn(); }
  if (O.run) {   // «Боевой выход»: потери прошлых заданий и выбранная помощь
    const m = O.mine.filter((u) => !u.pilot && u !== O.spot && u.cls !== 'medic').concat(O.mine.filter((u) => !u.pilot && u !== O.spot && u.cls === 'medic')), n = clamp(O.run.lost | 0, 0, Math.max(0, m.length - 1));
    const out = m.filter((u) => u.cls !== 'medic').reverse().concat(m.filter((u) => u.cls === 'medic')).slice(0, n); for (const u of out) removeUnit(u);
    if (n) { O.mine = O.mine.filter((u) => units.includes(u)); O.n0 = O.mine.length + 1; if (PL.squad) PL.squad.members = PL.squad.members.filter((u) => units.includes(u)); feed('Группа неполная: не хватает ' + n, 'bad'); }
    if (O.run.sup) { PL.kit += 2; PL.gren += 3; updateMedBtn(); updateGrenBtn(); $('bGren').hidden = false; feed('Снабжение: +2 аптечки, +3 гранаты', 'me'); }
    if (O.run.intel) { O.intel = true; feed('Разведданные: противник отмечен на карте', 'me'); }
    feed('Боевой выход: задание ' + (O.run.i + 1) + ' из ' + O.run.n, 'me');
  }
  { const st = !!O.def.stealth, b = $('bArt'), ic = b.querySelector('svg'); if (!ic.dataset.a) ic.dataset.a = ic.innerHTML; ic.innerHTML = st ? '<path d="M9 20l3-7 7-3 5 5-1 7-8 3zM4 8c4-4 9-5 14-3M18 5l-4-2M18 5l-3 3"/>' : ic.dataset.a; b.hidden = !st; if (st) { opProps(); updateArtBtn(); } }
  if (O.def.start) O.def.start(O);
  if (O.side.length) feed('Дополнительно: ' + O.side.map((q) => q.n.charAt(0).toLowerCase() + q.n.slice(1)).join('; '), 'me');
}
// заметность: до тревоги враг видит на ограниченном расстоянии, зависящем от света, позы и движения; сзади можно подойти
function opR(u, e, ep) {
  const O = B.op, me = !!e.isPlayer, night = isNight() && !FL.on, pr = me ? P.stance === 2 : u.prone || e.prone, cr = me ? P.stance === 1 : true;
  const mv = me ? P.moving * (P.sprint || P.gunRun ? 1.8 : 1) : Math.min(1, e.vel.length() / 4);
  let R = night ? (pr ? 13 : cr ? 32 : 58) : (pr ? 30 : cr ? 72 : 140);
  if (!me) R *= 0.06 + 0.05 * O.diff;   // свои идут осторожно: на обычной сложности группу выдаёт только сам игрок
  R *= 1 + 0.4 * mv; if (inForest(ep)) R *= 0.55; if (S.weather === 'fog') R *= 0.55; R *= [0.78, 0.95, 1.1][O.diff]; if (u.inv || u.vip) R *= 0.8; if (pr && mv < 0.05) R *= 0.65; if (me && O.inBush) R *= 0.4;
  if (O.fire && Math.hypot(ep.x - O.fire.x, ep.z - O.fire.z) < 13) R *= 1.6;   // у костра светло
  if (u.state === 'camp') R *= 0.45;
  return R;
}
function opSee(u, e, ep, d, c, tick) {
  const O = B.op, me = !!e.isPlayer, mv = me ? P.moving * (P.sprint || P.gunRun ? 1.8 : 1) : Math.min(1, e.vel.length() / 4);
  if (!me && !O.diff) { if (c) u.aw.set(e, 0); return; }
  const R = opR(u, e, ep), a = Math.abs(angDiff(faceYaw(ep.x - u.pos.x, ep.z - u.pos.z), u.yaw + u.head)), hear = d < (me ? (P.stance === 0 ? 3 + 7 * mv : P.stance === 1 ? 1.5 + 1.9 * mv : 1.4) : 1.2);
  let n = c;
  if (!hear && (d > R || a > 1.05)) n = Math.max(0, c - 0.22 * tick);
  else {
    if (me) _pt.copy(camera.position); else zonePoint(e, 'head', _pt);
    if (!los(_pe, _pt, u.veh, null)) n = Math.max(0, c - 0.25 * tick);
    else { const k = hear ? 1 : 1 - (d / R) * (d / R); n = Math.min(2, c + tick * (0.35 + 1.5 * k) * (a > 0.6 ? 0.6 : 1) * (0.8 + 0.2 * O.diff)); }
  }
  u.aw.set(e, n);
  if (me && n > O.sus) O.sus = n;
}
// свои ждут команды: лежат тихо, оружие на сектор
function opHush(u, dt) {
  u.target = null; u.aimT = 0; u.mv = lerp(u.mv, 0, dt * 6); u.crouchT = 1; if (B.op.lie && u.spot) u.prone = false; else if (B.op.def.stealth) u.prone = !!B.op.frz;
  u.head = lerp(u.head, Math.sin((u.scan += dt * 0.4)) * 0.5, dt * 2);
  u.yaw += angDiff(u.slot ? u.slot.yaw : P.yaw, u.yaw) * Math.min(1, dt * 1.5);
}
function opFreeFire(t) { const O = B.op; if (!O || !O.hush) { if (O && O.reHush) O.reHush = B.t + t; return; } O.hush = false; O.reHush = O.quiet && O.def.stealth ? B.t + t : 0; for (const u of units) if (u.team === B.side) { u.st = Math.min(u.st || 0, 0.2); u.pt = 0; } }
// первый залп засады: гранатомётчики разбирают машины, экипажи несколько секунд не понимают, откуда бьют
function opVolley(O, k) {
  const vs = O.vs.filter((v) => v.alive && !v.opV.esc), rp = units.filter((u) => u.team === 'h' && u.alive && u.cls === 'rpg'), ord = [vs[0], vs[vs.length - 1], vs[1], vs[2]].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const u of units) {
    if (!u.alive) continue;
    if (u.team === 'h') { u.st = 0; u.supp = 0; for (const v of vs) for (const e of [v.crew.drive, v.crew.gun]) if (e && e !== PL) know(u, e, 2); if (u.cls === 'rpg') { u.flankT = B.t + 60; u.cool = Math.min(u.cool, 0.3); u.aimT = 0.8; u.mag = 1; } }
    else { u.aw.clear(); u.target = null; u.blindT = B.t + rnd(3, 6) * k; u.st = Math.max(u.st || 0, rnd(1.5, 3) * k); }
  }
  rp.forEach((u, i) => { const v = ord[i % Math.max(1, ord.length)], e = v && (v.crew.drive || v.crew.gun); if (e) { u.target = e; u.yaw = faceYaw(v.pos.x - u.pos.x, v.pos.z - u.pos.z); } });
}
function opLoud(pos, R) {
  const O = B.op; if (!O || !O.quiet || O.loudT) return;
  if (O.id === 'ambush' || units.some((u) => u.team !== B.side && u.alive && u.pos.distanceTo(pos) < (R || 330))) { O.loudT = B.t + (O.id === 'ambush' ? 0.25 : 0.8); O.loudW = O.id === 'ambush' ? 'shot' : 'Стрельбу услышали'; }
}
function opShot(silent) { B.op.fired = true; if (B.op.def.shot) B.op.def.shot(B.op, silent); opFreeFire(7); if (!silent) opLoud(PL.pos); else if (B.op.id !== 'ambush' && !SS.curRifle().silent) opLoud(PL.pos, SS.curRifle().id === 'pya' ? 45 : 90); }   // с глушителем выстрел слышен метров на девяносто, у «Вала» и «Винтореза» — почти нет
function opAlarm(why) {
  const O = B.op; if (!O || !O.quiet) return;
  O.quiet = false; O.hush = false; O.reHush = 0; O.alarmT = B.t; O.why = why; if (O.def.stealth) { O.frz = false; for (const u of units) if (u.team === B.side) u.prone = false; }
  for (const u of units) {
    if (u.team === B.side || !u.alive) continue;
    if (u.wspd) { u.speed = u.wspd; u.wspd = 0; }
    if (u.state === 'camp') { u.state = 'pos'; u.st = rnd(1.5, 3.5); }
    u.patrol = null; u.inv = null; if (u.state === 'move' && !u.veh) { u.state = 'pos'; u.dest = null; }
  }
  if (O.def.alarm) O.def.alarm(O, why);
  if (O.def.stealth) updateArtBtn();
}
// «мозг» противника до тревоги: патрули ходят по маршруту, часовые стоят; после — обычный бой
function opBrain() {
  const O = B.op;
  if (O.def.mute) return;
  if (O.vip && O.run && O.vip.alive) O.vip.orderT = B.t + 60;
  if (!O.quiet) { brainAttack('r'); if (O.def.brain) O.def.brain(O); return; }
  for (const u of units) {
    const W = u.patrol; if (!W || !u.alive || u.state === 'move' || u.team === B.side) continue;
    if (W.wait > B.t) continue;
    if (u.vip && !W.pa) { W.pa = true; W.wait = B.t + rnd(5, 9); continue; } W.pa = false;   // офицер подолгу стоит у каждого поста
    const q = W.pts[W.i % W.pts.length]; W.i++; W.wait = W.i % 2 ? 0 : B.t + rnd(2, 6);
    sendTo(u, null, 0, new V3(q[0] + W.dx, 0, q[1] + W.dz), true);
  }
}
function opNotice() {   // часовой заметил: секунда-полторы, чтобы его снять, пока он не поднял тревогу
  const O = B.op;
  if (O.shouter && (!O.shouter.alive || O.shouter.down)) { O.shouter = null; O.log.push('снят'); feed('Часовой снят — тревоги нет', 'me'); }
  if (O.shouter) { if (B.t > O.shoutT) opAlarm(O.shoutW); return; }
  const mine = units.filter((u) => u.team !== B.side && !u.veh && !u.cap && !u.hid);
  for (const u of mine) {
    if (!u.alive) continue; let w = '';
    for (const [e, c] of u.aw) if (c >= 1 && e.alive && (e.isPlayer || O.diff)) { w = e.isPlayer ? 'Вас заметили' : 'Группу заметили'; break; }
    let T = 2.1 - 0.3 * O.diff;
    if (!w && u.patrol && !(u.vip && !O.diff)) for (const d of mine) if (!d.alive && Math.hypot(d.pos.x - u.pos.x, d.pos.z - u.pos.z) < (u.vip ? 7 : 11) && Math.abs(angDiff(faceYaw(d.pos.x - u.pos.x, d.pos.z - u.pos.z), u.yaw)) < 1.3) { w = 'Нашли тело часового'; T = 3; break; }
    if (w) { if (u.vip) T += 1; O.shouter = u; O.shoutT = B.t + T; O.shoutW = w; u.st = Math.max(u.st || 0, T); if (u.state === 'move') { u.state = 'pos'; u.dest = null; } if (u.patrol) u.patrol.wait = B.t + 6; feed(u.vip ? w + '! Офицер сейчас закричит — хватайте его!' : w + '! Снимите ' + (T > 2 ? 'патрульного' : 'часового') + ', пока он не поднял тревогу', 'bad'); break; }
  }
}
function opTick(dt) {
  const O = B.op; if (!O || B.over) return;
  if (O.reHush && B.t > O.reHush && O.quiet) { O.hush = true; O.reHush = 0; }
  if (O.loudT && B.t > O.loudT) { O.loudT = 0; opAlarm(O.loudW); }
  if (O.pl && B.t > O.plT) O.pl = false; rockTick(O, dt);
  O.def.tick(O, dt);
  if (B.over) return;
  if ((O.slow = (O.slow || 0) - dt) > 0) return; O.slow = 0.25;
  if (O.def.stealth) O.inBush = P.stance > 0 && OPX.some((q) => q.geometry === bushGeo && q.scale.x > 0.9 && Math.hypot(q.position.x - PL.pos.x, q.position.z - PL.pos.z) < 2.6);
  O.sus = Math.max(0, O.sus - 0.25 * 0.5); let m = 0; if (O.quiet) { for (const u of units) if (u.team !== B.side && u.alive && u.aw) { const c = u.aw.get(PL) || 0; if (c > m) m = c; } } O.sus = m;
  if (O.quiet && O.def.stealth) {
    opNotice(); invTick();
    // противник близко к игроку — группа залегает и ждёт, дальше он идёт один; отошёл — догоняют
    const fz = units.some((u) => u.team !== B.side && u.alive && !u.cap && u.pos.distanceTo(PL.pos) < (O.frz ? 62 : 52)), gr = PL.squad ? PL.squad.members.filter((u) => u.alive && u.pos.distanceTo(PL.pos) < 60) : [];
    if (PL.squad && fz !== !!O.frz) { O.frz = fz; if (fz) { for (const u of gr) if (u.state === 'move') { u.state = 'pos'; u.dest = null; } if (gr.length && !O.frzS) { O.frzS = true; cmdSay('Противник рядом. Группа залегла и ждёт — дальше вы один.'); } } }
    // кого из часовых игрок сейчас видит — для секторов обзора на карте; по нескольку человек за раз
    for (let i = 0; i < 6 && units.length; i++) { const u = units[O.vi = ((O.vi || 0) + 1) % units.length]; if (u.team !== B.side && u.alive && u.pos.distanceTo(PL.pos) < 130) { _pt.copy(u.pos); _pt.y += 1.4; if (los(camera.position, _pt, null, null)) u.vT = B.t; } }
  }
  if (!PL.alive && !units.some((u) => u.team === B.side && u.alive)) { endBattle(false, 'Группа погибла', true); return; }
  O.def.slow(O);
}
function opAct() { const O = B.op; if (!O || !B.active || B.over || !PL.alive || PL.downed || B.veh || B.drag || B.mounted || B.mortarMode || DRN.on) return null; return O.def.act ? O.def.act(O) : null; }
function opHud() {
  const O = B.op, ob = $('obj'); if (!ob) return;
  let h = O.def.hud(O);
  h += sideHud(O);
  if (O.quiet) { const k = O.shouter ? 5 : Math.min(5, Math.ceil(O.sus * 5)); h += '<br>' + opBar(k) + (O.inBush ? ' <span style="color:#9fdc7a">в кустах</span>' : ''); }
  ob.innerHTML = h;
}
// дуги вокруг прицела: с какой стороны вас замечают и насколько
function opArcs() {
  const O = B.op; let el = $('opArcs');
  if (!O || !O.quiet || !B.active || B.over || !PL.alive || S.hideArcs) { if (el && !el.hidden) el.hidden = true; return; }
  if (!el) { el = document.createElement('div'); el.id = 'opArcs'; el.innerHTML = '<i><b></b></i>'.repeat(3); $('hud').appendChild(el); }
  const L = []; for (const u of units) if (u.team !== B.side && u.alive && u.aw) { const c = u === O.shouter ? 2 : u.aw.get(PL) || 0; if (c > 0.1) L.push([c, u]); }
  if (!L.length) { if (!el.hidden) el.hidden = true; return; }
  L.sort((a, b) => b[0] - a[0]); el.hidden = false;
  for (let i = 0; i < 3; i++) {
    const n = el.children[i], q = L[i]; if (!q) { if (!n.hidden) n.hidden = true; continue; }
    n.hidden = false; const k = Math.min(1, q[0]), a = angDiff(faceYaw(q[1].pos.x - PL.pos.x, q[1].pos.z - PL.pos.z), P.yaw);
    n.style.transform = 'rotate(' + (-a * 57.3).toFixed(1) + 'deg)'; n.className = k > 0.75 ? 'hot' : ''; n.style.opacity = (0.35 + 0.65 * k).toFixed(2); n.firstChild.style.width = Math.round(18 + 30 * k) + 'px';
  }
}
function opMap(c, X, Y) {
  const O = B.op; if (!O) return;
  if (O.quiet && O.def.stealth && O.diff < 2) for (const u of units) {   // секторы обзора часовых: дальше края сектора вас в этой позе не видно
    if (u.team === B.side || !u.alive || u.cap || !(O.intel || B.t - (u.vT || -99) < 4)) continue;
    const yw = u.yaw + u.head, x = X(u.pos.x), y = Y(u.pos.z), rr = opR(u, PL, PL.pos) * (X(1) - X(0)), a = Math.atan2(-Math.cos(yw), -Math.sin(yw)), hot = (u.aw && u.aw.get(PL)) > 0.1;
    c.fillStyle = hot ? 'rgba(255,90,60,.5)' : 'rgba(255,210,90,.3)'; c.beginPath(); c.moveTo(x, y); c.arc(x, y, Math.max(4, rr), a - 1.05, a + 1.05); c.closePath(); c.fill();
    c.fillStyle = '#ff6a4a'; c.fillRect(x - 1.5, y - 1.5, 3, 3);
  } if (O.def.map) O.def.map(O, c, X, Y);
  for (const q of O.side) if (q.pos && !q.done && !q.fail) mapRing(c, X(q.pos.x), Y(q.pos.z), '#f2c94c', 4);
  if (O.intel) for (const u of units) if (u.team !== B.side && u.alive && !u.veh) { c.fillStyle = 'rgba(255,90,60,.85)'; c.beginPath(); c.arc(X(u.pos.x), Y(u.pos.z), 2.2, 0, TAU); c.fill(); }
}
function opStarList(O) { const alive = O.mine.filter((u) => u.alive || (u.down && !u.dead)).length + (PL.alive ? 1 : 0); return [[true, 'задание выполнено'], [alive >= Math.ceil(O.n0 * 0.7), 'потери не больше 30%'], [!!O.def.bonus(O), O.def.bonusT]]; }
function opStars(O) { return opStarList(O).filter((x) => x[0]).length; }
function opEnd(win, why, final) {
  const O = B.op, mm = Math.floor(B.t / 60), ss = String(Math.floor(B.t % 60)).padStart(2, '0');
  $('endE').textContent = final ? 'Спецоперация «' + O.def.name + '»' : 'Вы выбыли из боя'; $('endT').textContent = final ? (win ? 'Задание выполнено' : why) : why;
  const st = win && final ? opStars(O) : 0, h = O.mine || [], r = units.filter((u) => u.team !== B.side);
  const shots = STATS.shots - B.startShots;
  $('endP').innerHTML = (st ? '<div style="font-size:26px;color:#f2c94c;letter-spacing:4px">' + '★'.repeat(st) + '<span style="opacity:.3">' + '★'.repeat(3 - st) + '</span></div>' + opStarList(O).map((x) => (x[0] ? '<span style="color:#9fdc7a">✔ ' : '<span style="opacity:.55">✖ ') + x[1] + '</span>').join(' · ') + '<br>' + (sideList(O).length ? 'Дополнительно: ' + sideList(O).map((x) => (x[0] ? '<span style="color:#9fdc7a">✔ ' : '<span style="opacity:.55">✖ ') + x[1] + '</span>').join(' · ') + '<br>' : '') + '<br>' : '') +
    'Время: ' + mm + ':' + ss + '<br>' + O.def.sum(O) + '<br>Противников выведено: ' + r.filter((u) => !u.alive).length + ' из ' + Math.max(O.r0, r.length) + '<br>Погибло в группе: ' + (h.filter((u) => !u.alive && (u.dead || !u.down)).length + (PL.alive ? 0 : 1)) + ' из ' + (h.length + 1) + (h.some((u) => u.down && !u.alive && !u.dead) ? ', ранено ' + h.filter((u) => u.down && !u.alive && !u.dead).length : '') + '<br>Лично вами: ' + B.kills + ' · выстрелов ' + shots + ', попаданий ' + B.hitsE;
  if (final && window.OPSUI) window.OPSUI.finish(O.id, O.diff, st, { side: O.side.length > 0 && sideList(O).every((x) => x[0]), cond: O.cond, run: O.run, win, lost: h.filter((u) => !u.pilot && !u.alive && (u.dead || !u.down)).length });
}
/* --- ЗАСАДА НА КОЛОННУ --- */
const ROADP = [[-760, -1400], [-660, -1345], [-560, -1318], [-440, -1322], [-320, -1300], [-220, -1272], [-130, -1258], [-40, -1262], [60, -1272], [150, -1286], [250, -1310]];
function roadBuild(O) {
  const cv = new THREE.CatmullRomCurve3(ROADP.map(([x, z]) => new V3(x, 0, z))), L = cv.getLength(), n = Math.round(L / 4), pts = cv.getSpacedPoints(n); pts.forEach((p) => { p.y = terrainH(p.x, p.z); }); O.path = pts;
  const W = 5.2, pos = [], uv = [], idx = [], K = 6;
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, nx = -dz / d, nz = dx / d;
    for (let k = 0; k <= K; k++) { const o = (k / K - 0.5) * W, x = p.x + nx * o, z = p.z + nz * o; pos.push(x, terrainH(x, z) + 0.05, z); uv.push(k / K, i * 4 / 6); }
    if (i < n) for (let k = 0; k < K; k++) { const q = i * (K + 1) + k; idx.push(q, q + 1, q + K + 1, q + 1, q + K + 2, q + K + 1); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), im = x.createImageData(128, 128), sm = (a, b, t) => { t = clamp((t - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {   // две накатанные колеи, между ними трава
    const u = i / 127, w = 0.02 * Math.sin(j / 128 * TAU), rut = Math.max(1 - sm(0.05, 0.15, Math.abs(u - 0.27 + w)), 1 - sm(0.05, 0.15, Math.abs(u - 0.73 + w))), edge = sm(0, 0.14, u) * sm(0, 0.14, 1 - u), r = Math.random(), q = (j * 128 + i) * 4;
    const s = 0.82 + r * 0.3; im.data[q] = 128 * s; im.data[q + 1] = 112 * s; im.data[q + 2] = 84 * s; im.data[q + 3] = 255 * clamp((0.28 + 0.65 * rut) * edge * (0.75 + 0.5 * r), 0, 1);
  }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })); m.receiveShadow = SHD; m.renderOrder = -1; m.userData = { own: true, tex: t }; scene.add(m); OPX.push(m);
}
const roadD = (O, p) => { let b = 1e9, k = 0; for (let i = 0; i < O.path.length; i += 2) { const d = Math.abs(O.path[i].x - p.x) + Math.abs(O.path[i].z - p.z); if (d < b) { b = d; k = i; } } return [Math.hypot(O.path[k].x - p.x, O.path[k].z - p.z), k]; };
function opMine() {
  const f = 1.8, pos = new V3(P.x - Math.sin(P.yaw) * f, 0, P.z - Math.cos(P.yaw) * f), rd = B.op.path ? roadD(B.op, pos) : null;
  if (rd && rd[0] < 3.4) { const q = B.op.path[rd[1]], n = B.op.path[Math.min(B.op.path.length - 1, rd[1] + 1)], d = Math.hypot(n.x - q.x, n.z - q.z) || 1; const s = MINES.length % 2 ? 1 : -1; pos.x = q.x - (n.z - q.z) / d * 1.0 * s * 0.6; pos.z = q.z + (n.x - q.x) / d * 1.0 * s * 0.6; }
  if (MINES.some((m) => m.kind === 'at' && Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z) < 5)) { feed('Мина уже стоит рядом — отойдите на пять метров', 'bad'); return; }
  const put = () => { if (!PL.alive || !(PL.atm > 0) || !B.op) return; mineAdd('at', pos, PL.team, PL, P.yaw); PL.atm--; SS.sfx('magIn', 0.5); feed('ТМ-62 установлена' + (rd && rd[0] < 3.4 ? ' в колею' : '') + ', осталось ' + PL.atm, 'me'); };
  if (!SS.startAction || !SS.startAction('bandage', 2.2, put, 0.95)) put();
}
const vOut = (v) => !v.alive || !(Object.values(v.crew).some((u) => u && u.alive && u !== PL) || v.pass.length);
function opDrive(v, dt) {
  const O = B.op, V = v.opV; if (O && O.def.drive) { O.def.drive(O, v, dt); return; }
  if (!O || !O.path) { vehDrive(v, 0, 0, dt); return; }
  const pts = O.path, N = pts.length - 1;
  while (V.i < N && Math.hypot(pts[V.i + 1].x - v.pos.x, pts[V.i + 1].z - v.pos.z) < Math.hypot(pts[V.i].x - v.pos.x, pts[V.i].z - v.pos.z)) V.i++;
  for (let k = V.i + 2; k <= Math.min(N, V.i + 12); k += 2) if (Math.hypot(pts[k].x - v.pos.x, pts[k].z - v.pos.z) < 8) { V.i = k; break; }   // объехал — снова на дороге
  if (V.mode === 'halt' || B.t < O.goT) { vehGo(v, null, dt); return; }
  let vm = V.mode === 'run' ? 15 : 9, off = 0;
  for (const o of VEH) {
    if (o === v || !o.opV) continue; const gap = (o.opV.i - V.i) * 4;
    if (gap <= 0 || gap > 60) continue;
    const still = !o.alive || Math.abs(o.sp) < 1.5;
    if (V.mode === 'run' && still && gap < 34) off = v.opV.k % 2 ? 8 : -8;
    else if (gap < 18) vm = Math.min(vm, still ? 0 : 4); else if (gap < 27) vm = Math.min(vm, Math.max(3, Math.abs(o.sp)));
    else if (V.mode === 'go' && gap > 38) vm = Math.min(12, Math.max(vm, 11));
  }
  if (vm <= 0) { vehGo(v, null, dt); return; }
  v.vmax = vm; const t = pts[Math.min(N, V.i + (V.mode === 'run' ? 6 : 5))], n = pts[Math.min(N, V.i + 8)], a = pts[Math.max(0, V.i)], d = Math.hypot(n.x - a.x, n.z - a.z) || 1;
  if (!V.d) V.d = new V3(); V.d.set(t.x - (n.z - a.z) / d * off, 0, t.z + (n.x - a.x) / d * off);
  vehGo(v, V.d, dt, 1);
}
function convoyDrop(v) {   // машина встала — десант к бою
  const V = v.opV, g = V.g; if (!g || g.ms === 'fight' || Math.abs(v.sp) > 2.5) return;
  let i = 0; for (const u of v.pass.slice()) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, i++); }
  g.ms = 'fight'; g.phase = 'deploy'; g.dropT = B.t;
}
function convoyVeh(O, kind, k, i, n) {
  const p = O.path[i], q = O.path[i + 2], v = vehMake(kind, 'r', new V3(p.x, terrainH(p.x, p.z), p.z), faceYaw(q.x - p.x, q.z - p.z));
  v.opV = { i, k, mode: 'go' }; v.crewed = true; vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun');
  const comp = ['lead', 'rifle', 'mg', 'rifle', 'rpg', 'rifle', 'medic'], g = { id: 'cv' + k, team: 'r', name: 'Десант ' + v.K.name, members: [], phase: 'deploy', route: [], wi: 0, turn: 0, smoked: false, order: 'hold', tactic: k % 2 ? 'flankL' : 'front', motor: true, ms: 'ride', smoked: k % 2 === 0 };
  for (let j = 0; j < Math.min(n, v.K.cap); j++) { const u = makeUnit('r', comp[j], v.pos.clone(), v.yaw); u.nvg = true; u.squad = g; g.members.push(u); vehBoard(v, u, 'pass'); }
  squads.push(g); v.opV.g = g; O.vs.push(v); return v;
}
/* --- ДИВЕРСИЯ --- */
const EXFIL = [164, -1700];
let mastGeo = null, depotGeo = null, chargeGeo = null;
function opGeos() {
  if (mastGeo) return;
  const S0 = 0x6d7268, it = []; for (const [a, b] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) it.push(BX(0.09, 14, 0.09, a * 0.7, 7, b * 0.7, S0));
  for (let y = 1; y < 14; y += 1.6) { it.push(BX(0.9, 0.05, 0.05, 0, y, -0.42, S0), BX(0.9, 0.05, 0.05, 0, y, 0.42, S0), BX(0.05, 0.05, 0.9, -0.42, y, 0, S0), BX(0.05, 0.05, 0.9, 0.42, y, 0, S0)); }
  it.push(BX(0.06, 3.2, 0.06, 0, 15.4, 0, 0x555a50), BX(1.8, 0.05, 0.05, 0, 14.6, 0, 0x555a50), BX(1.3, 0.05, 0.05, 0, 15.4, 0, 0x555a50), BX(0.7, 0.7, 0.12, 0.5, 11.5, 0.45, 0xb9beb4), BX(1.3, 1.15, 0.8, 1.5, 0.6, 0.2, 0x4b5540), BX(0.9, 0.5, 0.06, 1.5, 0.75, -0.22, 0x23271f));
  mastGeo = merge(it);
  const d = []; for (let i = 0; i < 9; i++) d.push(BX(1.25, 0.42, 0.55, (i % 3 - 1) * 1.35, 0.22 + Math.floor(i / 3) * 0.44, (i % 2) * 0.12, i % 2 ? 0x55603c : 0x4d5836)); for (let i = 0; i < 4; i++) d.push(BX(0.5, 0.75, 0.5, -1.5 + i * 0.95, 0.38, 1.05, 0x5b4c34)); d.push(BX(4.6, 0.06, 2.6, 0, 1.75, 0.3, 0x465037, 0.06), BX(0.08, 1.75, 0.08, -2.2, 0.87, -0.9, 0x4a3a28), BX(0.08, 1.75, 0.08, 2.2, 0.87, -0.9, 0x4a3a28), BX(0.08, 1.75, 0.08, -2.2, 0.87, 1.5, 0x4a3a28), BX(0.08, 1.75, 0.08, 2.2, 0.87, 1.5, 0x4a3a28));
  depotGeo = merge(d);
  chargeGeo = merge([BX(0.3, 0.14, 0.2, 0, 0.07, 0, 0x6b6a45), BX(0.12, 0.05, 0.1, 0, 0.16, 0, 0x22261f), BX(0.02, 0.02, 0.02, 0.03, 0.19, 0, 0xff3322)]);
}
function opGuard(cls, x, z, yaw, g) { const s = { pos: new V3(x, terrainH(x, z), z), yaw, used: null, pp: true }, u = makeUnit('r', cls, s.pos, yaw); u.slot = s; u.home = s; u.crouch = u.crouchT = 0; u.nvg = B.op.diff > 1; u.squad = g; g.members.push(u); return u; }
function opPatrol(name, pts, n) {
  const g = { id: 'p' + squads.length, team: 'r', name, members: [], phase: 'deploy', route: [], wi: 0, turn: 0, smoked: true, order: 'hold', tactic: 'flankL' };
  for (let k = 0; k < n; k++) { const u = makeUnit('r', k ? 'rifle' : 'lead', new V3(pts[0][0] + k * 1.6, 0, pts[0][1] + k * 1.4), 0); u.pos.y = terrainH(u.pos.x, u.pos.z); u.wspd = u.speed; u.speed = 1.5; u.patrol = { pts, i: 1, wait: 0, dx: k * 1.6, dz: k * 1.4 }; u.crouch = u.crouchT = 0; u.squad = g; g.members.push(u); }
  squads.push(g); return g;
}
function opBlow(t, k) {
  t.set = false; t.blown = true; const p = t.pos.clone(); p.y = terrainH(p.x, p.z) + 0.8;
  explode(p, 3.2, { by: 'player', owner: PL, weap: 'charge' }); if (t.kind === 'depot') { for (let i = 0; i < 4; i++) setTimeout(() => { if (B.active && B.op) explode(p.clone().add(new V3(gauss() * 3, 0.3, gauss() * 3)), rnd(1, 1.8), { by: 'player', owner: PL, weap: 'charge' }); }, 500 + i * 600 + rnd(0, 400)); }
  for (const m of t.mesh) { if (t.kind === 'mast') { m.rotation.z = 1.42; m.position.y += 0.2; } else m.visible = false; }
  if (t.cm) t.cm.visible = false; fires.push({ pos: p.clone(), t: 60, acc: 0 });
}
const nextT = (O) => O.tg.filter((t) => !t.set && !t.blown).sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0] || null;
/* --- СНАЙПЕРСКАЯ ДУЭЛЬ --- */
let hayGeo = null, bushGeo = null, trunkGeo = null, ruinGeo = null, helmGeo = null;
function duelGeos() {
  if (hayGeo) return;
  const lump = (r, sx, sy, sz, x, y, z, c, seed) => {   // бугристый ком: стог, куст
    const g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position, col = new Float32Array(p.count * 3), k = new THREE.Color(c);
    for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), d = p.getZ(i), n = 1 + 0.1 * Math.sin(a * 5 + seed) * Math.cos(d * 6 - seed) + 0.06 * Math.sin(b * 11 + seed * 2), h = 0.62 + 0.38 * clamp((b / r + 1) / 2, 0, 1), v = 0.9 + 0.1 * Math.sin(i * 12.9 + seed); p.setXYZ(i, x + a * sx * n, Math.max(-0.1, y + b * sy * n), z + d * sz * n); col[i * 3] = k.r * h * v; col[i * 3 + 1] = k.g * h * v; col[i * 3 + 2] = k.b * h * v; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); g.deleteAttribute('uv'); return g;
  };
  const join = (l) => { let n = 0; l.forEach((g) => { n += g.attributes.position.count; }); const o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const a = new Float32Array(n * 3); let q = 0; for (const g of l) { a.set(g.attributes[k].array, q); q += g.attributes[k].array.length; } o.setAttribute(k, new THREE.BufferAttribute(a, 3)); } l.forEach((g) => g.dispose()); return o; };
  hayGeo = join([lump(1, 1.9, 1.75, 1.8, 0, 0.55, 0, 0xa8925a, 1), lump(1, 1.2, 1.1, 1.2, 0.1, 1.6, 0, 0xb39c63, 4)]);
  bushGeo = join([lump(1, 1.3, 0.95, 0.9, -1.0, 0.45, 0, 0x4d5c30, 2), lump(1, 1.4, 1.2, 1, 0.5, 0.6, 0.15, 0x55652f, 5), lump(1, 0.9, 0.7, 0.8, 1.7, 0.3, -0.1, 0x5c6a38, 7)]);
  trunkGeo = merge([BX(4.2, 0.5, 0.52, 0, 0.27, 0, 0x5b4a36), BX(0.18, 0.18, 1.1, -1.2, 0.5, 0.5, 0x4d3e2d), BX(0.16, 0.9, 0.16, 1.1, 0.7, 0, 0x4d3e2d), BX(0.14, 0.14, 0.9, 0.2, 0.42, -0.5, 0x4d3e2d)]);
  ruinGeo = merge([BX(4.6, 0.75, 0.4, 0, 0.37, 0, 0x8b8172), BX(1.7, 0.7, 0.4, -1.4, 1.05, 0, 0x857b6c), BX(0.7, 0.45, 0.4, -1.8, 1.6, 0, 0x7d7466), BX(0.8, 0.3, 0.5, 1.6, 0.15, 0.7, 0x7a7164), BX(0.5, 0.25, 0.4, 0.4, 0.12, 0.9, 0x857b6c)]);
  helmGeo = merge([BX(0.24, 0.13, 0.27, 0, 0.06, 0, 0x4f5a3a), BX(0.19, 0.06, 0.21, 0, 0.15, 0, 0x55603f), BX(0.03, 0.55, 0.03, 0, -0.27, 0, 0x5b4a36)]);
}
const azOf = (from, to) => Math.round(((-faceYaw(to.x - from.x, to.z - from.z) * 180 / Math.PI) % 360 + 360) % 360);
const opBar = (k) => '<span style="color:' + (k >= 4 ? '#ff7a5c' : k >= 2 ? '#f2c94c' : '#9fdc7a') + '">Заметность <i class="opbar">' + [1, 2, 3, 4, 5].map((q) => '<i' + (q <= k ? ' class="on"' : '') + '></i>').join('') + '</i></span>';
// лёжки: стог, куст, бревно, развалины; снайпер лежит сбоку, наполовину закрыт предметом
function duelHides(O, n) {
  const eye = new V3(O.me.x, terrainG(O.me.x, O.me.z) + 0.5, O.me.z), p = new V3(), list = [];
  for (let t = 0; t < 1500 && list.length < n; t++) {
    const x = rnd(-150 - 40 * O.diff, 170 + 40 * O.diff), z = -1172 - rnd(...[[150, 270], [170, 330], [190, 380]][O.diff]), y = terrainH(x, z), sep = t < 700 ? 55 : 38;
    if (y < 0.2 || inForest({ x, z }) || list.some((h) => Math.hypot(h.pos.x - x, h.pos.z - z) < sep)) continue;
    p.set(x, y + 0.4, z); if (SS.obstHit(eye, p) != null || staticHit(eye, p) != null || !los(eye, p)) continue;
    const yaw = faceYaw(O.me.x - x, O.me.z - z), k = list.length % 4, sd = Math.random() < 0.5 ? -1 : 1, rx = Math.cos(yaw), rz = -Math.sin(yaw), off = [2.1, 2.3, 2.2, 2.5][k];
    const ox = x + rx * sd * off - Math.sin(yaw) * 0.5, oz = z + rz * sd * off - Math.cos(yaw) * 0.5;
    opMesh([hayGeo, bushGeo, trunkGeo, ruinGeo][k], lamV, ox, oz, yaw);
    if (k !== 1) { const s0 = SOLID.length, cv = wallCover(ox, oz, yaw, [2.8, 0, 4, 4.4][k], [2.6, 0, 0.5, 0.4][k], [2, 0, 0.5, 0.75][k], { gy: terrainH(ox, oz) }); BUILT.covers.push(cv); SG.dirty = true; for (let i = s0; i < SOLID.length; i++) BUILT.solids.push(SOLID[i]); }
    list.push({ pos: new V3(x, y, z), yaw, k, n: ['у стога', 'у куста', 'у бревна', 'у развалин'][k], used: null });
  }
  return list;
}
function duelGo(O, u, why) {   // смена позиции: перебежка — лучшее время его достать
  const s = u.sn, c = O.hides.filter((h) => !h.used && h !== s.h).map((h) => ({ h, d: Math.abs(h.pos.distanceTo(u.pos) - 85) + Math.random() * 45 })).sort((a, b) => a.d - b.d)[0];
  if (!c) { s.t = B.t + 6; s.st = 'wait'; return; }
  if (s.h) s.h.used = null; s.h = c.h; c.h.used = u; s.st = 'go'; s.tg = null; s.shots = 0;
  sendTo(u, null, 0, c.h.pos.clone(), true); u.run = true; u.orderT = B.t + 90; u.hideT = B.t + 90; u.prone = false;
  if (duelSpotter(O) && Math.random() < 0.75) O.say = { t: B.t + rnd(0.8, 1.8), u, k: 'run' };
}
const duelSpotter = (O) => O.spot && O.spot.alive;
const _dp = new V3(), _de = new V3();
const duelEye = (u, o) => o.set(u.pos.x - Math.sin(u.yaw) * 0.35, u.pos.y + 0.36, u.pos.z - Math.cos(u.yaw) * 0.35);
const duelSee = (u, pt) => los(duelEye(u, _de), pt, null, null);
function duelPick(O, u) {
  const s = u.sn;
  if (O.heat > 0.5 && PL.alive && !PL.downed && duelSee(u, camera.position)) return { e: PL };
  if (O.baitT > B.t && s.bait !== O.baits) { s.bait = O.baits; if (Math.random() < [0.92, 0.7, 0.45, 0.25][Math.min(3, O.baits - 1)]) return { bait: true }; }
  const c = O.mine.filter((m) => m.alive && !m.down && m.crouch < 0.75 && duelSee(u, zonePoint(m, 'head', _dp)));
  return c.length ? { e: c[Math.floor(Math.random() * c.length)] } : null;
}
function duelShoot(O, u) {
  const s = u.sn, tg = s.tg, pt = new V3(); let sp = 0.9 - 0.12 * O.diff, vel = null;
  if (tg.bait) { pt.copy(O.baitM.position); pt.y += 0.08; sp = 0.35; O.baitT = 0; O.baitHit = B.t + 0.45; }
  else if (tg.e === PL) {
    pt.copy(camera.position); pt.y -= 0.12; vel = PL.vel; const z = s.zero && s.zero.distanceTo(PL.pos) < 2.6 ? s.zn : 0;   // по новой позиции первая пуля — пристрелочная
    const m = z === 0 ? 0.75 - 0.15 * O.diff : z === 1 ? 0.3 - 0.1 * O.diff : 0; pt.x += (Math.random() < 0.5 ? -1 : 1) * m; pt.y += rnd(-0.1, 0.45) * m; sp = 0.45;
    s.zero = PL.pos.clone(); s.zn = z + 1;
  } else { zonePoint(tg.e, 'head', pt); vel = tg.e.vel; }
  u.rangeErr = 0; u.mag = 10; npcFireAt(u, pt, vel, sp, 0, duelEye(u, new V3()));
  for (let i = 0; i < 5; i++) SS.fxPuff(_dp.set(_de.x + gauss() * 0.3, u.pos.y + 0.12, _de.z + gauss() * 0.3), 0xcfc3a4, 0.5, 3.2, rnd(1.8, 3), _pt.set(gauss() * 0.8, 0.7, gauss() * 0.8), 0.6);
  s.shots++; O.eshots++; if (duelSpotter(O) && !(O.say && O.say.k === 'shot')) O.say = { t: B.t + 1.3 + 0.4 * O.diff, u, k: 'shot' };
}
function duelUnit(u, dt) {
  const O = B.op;
  u.target = null; u.vel.set(0, 0, 0); u.mv = lerp(u.mv, 0, dt * 6);
  if (u.team === B.side) {   // свои сидят в окопах и изредка выглядывают
    u.crouchT = u.supp < 0.8 && Math.sin(B.t * 0.32 + u.id * 2.1) > 0.35 ? 0.2 : 1; u.prone = false;
    u.yaw += angDiff(u.slot ? u.slot.yaw : 0, u.yaw) * Math.min(1, dt * 2); u.head = lerp(u.head, Math.sin((u.scan += dt * 0.5)) * 0.6, dt * 2); return true;
  }
  const s = u.sn; if (!s) return false;
  u.prone = true; u.crouchT = 1; u.head = lerp(u.head, 0, dt * 4);
  if (s.st === 'go') { s.st = 'wait'; s.t = B.t + rnd(5, 9) - O.diff; }
  const near = u.supp > 1.1;
  if (near && !s.scare) { s.scare = true; s.st = 'out'; s.t = B.t + rnd(1.2, 2.6); } else if (!near) s.scare = false;
  if (s.st === 'wait') { u.yaw += angDiff(s.h.yaw + Math.sin(B.t * 0.2 + u.id) * 0.25, u.yaw) * Math.min(1, dt * 1.5); if (B.t > s.t) { s.tg = duelPick(O, u); if (s.tg) { s.st = 'aim'; s.nov = 0; s.t = B.t + rnd(2.4, 3.4) - 0.35 * O.diff; } else if ((s.nov = (s.nov || 0) + 1) > 5) { s.nov = 0; duelGo(O, u); } else s.t = B.t + rnd(1.5, 3); } }
  else if (s.st === 'aim') {
    const e = s.tg.e, p = s.tg.bait ? O.baitM.position : e === PL ? camera.position : zonePoint(e, 'head', _dp);
    if (s.tg.bait ? !(O.baitT > B.t) : !e.alive) { s.st = 'wait'; s.t = B.t + 2; return true; }
    u.yaw += angDiff(faceYaw(p.x - u.pos.x, p.z - u.pos.z), u.yaw) * Math.min(1, dt * 5);
    if ((s.gl = (s.gl || 0) - dt) <= 0) { s.gl = s.gon ? rnd(0.12, 0.45) : rnd(0.1, 0.24); s.gon = !s.gon && duelSee(u, camera.position); }   // блик прицела
    if (B.t > s.t) { if (s.tg.bait || duelSee(u, p)) { duelShoot(O, u); s.st = 'out'; s.t = B.t + rnd(1.6, 3.4); } else { s.st = 'wait'; s.t = B.t + rnd(1, 2.5); } }
  } else if (s.st === 'out' && B.t > s.t) { if (s.shots >= 2 || near || s.scare || Math.random() < 0.55) duelGo(O, u); else { s.st = 'wait'; s.t = B.t + rnd(4, 8); } }
  return true;
}
function duelDraw(O, o, W, H, D) {   // блик оптики — короткая четырёхлучевая искра
  for (const u of O.foes) {
    const s = u.sn; if (!u.alive || s.st !== 'aim' || !s.gon) continue;
    duelEye(u, _de); _de.y += 0.08; const q = toScreen(_de, W, H); if (!q) continue;
    const zoom = clamp(70 / (camera.fov || 70), 1, 8), r = (2.6 + 1.5 * Math.sqrt(zoom)) * D, g = o.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(236,246,255,.75)'); g.addColorStop(1, 'rgba(220,238,255,0)'); o.fillStyle = g; o.beginPath(); o.arc(q[0], q[1], r, 0, TAU); o.fill();
    o.strokeStyle = 'rgba(255,255,255,.8)'; o.lineWidth = 0.8 * D; o.beginPath(); o.moveTo(q[0] - r * 1.5, q[1]); o.lineTo(q[0] + r * 1.5, q[1]); o.moveTo(q[0], q[1] - r * 1.1); o.lineTo(q[0], q[1] + r * 1.1); o.stroke();
  }
}
function duelSay(O) {
  const q = O.say; if (!q || B.t < q.t) return; O.say = null; if (!q.u.alive || !duelSpotter(O)) return;
  const az = azOf(PL.pos, q.u.pos), D = PL.pos.distanceTo(q.u.pos), er = [6, 22, 0][O.diff];
  if (O.diff > 1) { feed('Наблюдатель: ' + (q.k === 'run' ? 'перебегает' : 'выстрел') + ', азимут примерно ' + Math.round((az + rnd(-7, 7) + 360) % 360 / 5) * 5 + '!', 'me'); return; }
  const m = q.u.pos.clone(); m.x += gauss() * er; m.z += gauss() * er; m.y = terrainH(m.x, m.z); O.rep = { pos: m, t: B.t + 12 };
  B.mark = { pos: m, name: q.k === 'run' ? 'Перебегает' : 'Выстрел', t: B.t + 9 };
  feed('Наблюдатель: ' + (q.k === 'run' ? 'перебегает! Азимут ' + az : 'выстрел! Азимут ' + az + ', ' + Math.round(D / 10) * 10 + ' м' + (q.u.sn.h ? ', ' + q.u.sn.h.n : '')), 'me');
}
function duelBait(O) {
  const c = O.mine.filter((m) => m.alive && !m.down).sort((a, b) => b.pos.distanceTo(PL.pos) - a.pos.distanceTo(PL.pos))[0]; if (!c) return;
  O.baits++; O.baitT = B.t + 11; O.baitC = B.t + 20; c.crouch = c.crouchT = 1; const y = c.slot ? c.slot.yaw : 0;
  O.baitM.position.set(c.pos.x - Math.sin(y) * 0.35 + 0.5, c.pos.y + 1.0, c.pos.z - Math.cos(y) * 0.35); O.baitM.rotation.set(0, y, 0); O.baitY = O.baitM.position.y; O.baitM.visible = true;
  feed('Боец поднимает каску над бруствером. Смотрите, откуда выстрелят!', 'me');
}

/* --- ОБЩИЕ ПРИЁМЫ: нож, камень, маскировка тел, дополнительные задачи --- */
const opG = {};   // модели для заданий, строятся один раз
function opProps() {
  duelGeos(); opGeos(); if (opG.fuel) return;
  const col = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c), p = g.attributes.normal; for (let i = 0; i < n; i++) { const s = 0.72 + 0.28 * Math.max(0, p.getY(i)); a[i * 3] = k.r * s; a[i * 3 + 1] = k.g * s; a[i * 3 + 2] = k.b * s; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
  const join = (l) => { let n = 0; l.forEach((g) => { n += g.attributes.position.count; }); const o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const a = new Float32Array(n * 3); let q = 0; for (const g of l) { a.set(g.attributes[k].array, q); q += g.attributes[k].array.length; } o.setAttribute(k, new THREE.BufferAttribute(a, 3)); } l.forEach((g) => g.dispose()); return o; };
  const box = (w, h, d, x, y, z, c, rz) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); g.translate(x, y, z); return col(g, c); };
  const cyl = (r, h, x, y, z, c, lay) => { const g = new THREE.CylinderGeometry(r, r, h, 14); if (lay) g.rotateZ(Math.PI / 2); g.translate(x, y, z); return col(g, c); };
  const b = []; for (let i = 0; i < 9; i++) b.push(cyl(0.3, 0.88, -1.9 + (i % 5) * 0.72, 0.44, i > 4 ? 1.05 : 0.35, i % 3 ? 0x4c5a3c : 0x6b4a34)); b.push(cyl(0.95, 3.6, 0, 1.45, -0.95, 0x59664a, true), box(3.2, 0.5, 0.2, 0, 0.35, -1.5, 0x3a4032), box(3.2, 0.5, 0.2, 0, 0.35, -0.4, 0x3a4032), cyl(0.2, 0.25, 0.4, 2.45, -0.95, 0x3a4032)); opG.fuel = join(b);
  opG.radar = join([box(2.4, 1.5, 1.7, 0, 1.0, 0, 0x4b5540), box(2.5, 0.25, 1.8, 0, 0.2, 0, 0x2c3028), box(0.8, 0.6, 0.06, 0.4, 1.2, 0.88, 0x1d2119), cyl(0.07, 2.6, -0.6, 3.0, 0, 0x6d7268), box(2.8, 1.1, 0.08, -0.6, 4.4, 0, 0x7d8478), box(2.8, 0.06, 0.4, -0.6, 4.95, 0.12, 0x6d7268), box(2.8, 0.06, 0.4, -0.6, 3.85, 0.12, 0x6d7268), cyl(0.3, 0.7, 1.7, 0.35, 0.6, 0x55603c)]);
  opG.table = join([box(1.3, 0.05, 0.8, 0, 0.78, 0, 0x6b5236), box(0.06, 0.78, 0.06, -0.58, 0.39, -0.33, 0x54402a), box(0.06, 0.78, 0.06, 0.58, 0.39, -0.33, 0x54402a), box(0.06, 0.78, 0.06, -0.58, 0.39, 0.33, 0x54402a), box(0.06, 0.78, 0.06, 0.58, 0.39, 0.33, 0x54402a), box(0.34, 0.24, 0.2, 0.4, 0.93, -0.18, 0x3c4634), box(0.01, 0.7, 0.01, 0.5, 1.3, -0.2, 0x222222)]);
  opG.map = join([box(0.62, 0.012, 0.46, -0.18, 0.815, 0.06, 0xd8cfa8), box(0.5, 0.014, 0.03, -0.18, 0.817, 0.0, 0x8c4a36), box(0.03, 0.014, 0.36, -0.3, 0.817, 0.06, 0x3f6b8a)]);
  opG.cable = join([box(0.5, 0.75, 0.3, 0, 0.55, 0, 0x5b6350), box(0.42, 0.62, 0.02, 0, 0.56, 0.16, 0x474e3f), cyl(0.05, 1.1, -0.42, 0.1, 0.1, 0x181818, true), cyl(0.05, 1.3, 0.6, 0.08, -0.05, 0x181818, true), box(0.1, 0.1, 0.02, 0.1, 0.72, 0.175, 0xd8b93a)]);
  { const s = new THREE.Shape(); s.moveTo(-1.9, 0); s.lineTo(-1.75, 1.0); s.lineTo(0, 2.15); s.lineTo(1.75, 1.0); s.lineTo(1.9, 0); const g = new THREE.ExtrudeGeometry(s, { depth: 4.2, bevelEnabled: false }); g.translate(0, 0, -2.1); opG.tent = join([col(g, 0x59654a), box(0.9, 1.7, 0.03, 0, 0.85, 2.12, 0x22271c), box(0.9, 1.7, 0.03, 0, 0.85, -2.12, 0x22271c)]); }
  { const w = []; for (let i = -3; i <= 3; i++) { w.push(box(0.05, 1.05, 0.05, i * 2.4, 0.45, 0, 0x54402a, (i % 2) * 0.12)); if (i < 3) for (const y of [0.25, 0.55, 0.85]) w.push(box(2.42, 0.014, 0.014, i * 2.4 + 1.2, y, 0, 0x8b8b80)); } opG.wire = join(w); }
  opG.rock = col(new THREE.IcosahedronGeometry(0.07, 0), 0x8a857a);
  opG.ied = join([box(0.42, 0.16, 0.32, 0, 0.05, 0, 0x5a5138), box(0.02, 0.34, 0.02, 0.15, 0.25, 0, 0x202020)]);
}
// действие с задержкой: кнопка → полоса выполнения → результат; отошёл — сорвалось
function opDo(O, dur, label, fn) {
  if (O.pl) return; const p0 = PL.pos.clone(), done = () => { O.pl = false; if (B.op !== O || !PL.alive || PL.downed || B.over) return; if (PL.pos.distanceTo(p0) > 2.5) { feed('Прервано: вы отошли', 'bad'); return; } fn(); };
  O.pl = true; O.plT = B.t + dur + 2; if (!SS.startAction || !SS.startAction('bandage', dur, done, 0.96)) { O.pl = false; feed('Сначала закончите перезарядку / действие', 'me'); } else feed(label + '… (' + Math.round(dur) + ' с)', 'me');
}
// дополнительные задачи: {k, n, pos?, t?, dur?, fn?, chk?}
const sideGet = (O, k) => O.side && O.side.find((q) => q.k === k);
function sideDone(O, k) { const q = sideGet(O, k); if (!q || q.done || q.fail) return; q.done = true; feed('Дополнительно: ' + q.n + ' — выполнено', 'me'); SS.sfx('click', 0.6); }
function sideAct(O) {
  const q = O.side && O.side.find((s) => s.pos && !s.done && !s.fail && s.t && Math.hypot(s.pos.x - PL.pos.x, s.pos.z - PL.pos.z) < (s.r || 2.8)); if (!q) return null;
  return { t: q.t, go: () => opDo(O, q.dur || 3, q.say || q.n, () => { if (q.done) return; sideDone(O, q.k); if (q.fn) q.fn(); }) };
}
const sideList = (O) => (O.side || []).map((q) => [q.done || !!(q.chk && !q.fail && q.chk(O)), q.n]);
const sideHud = (O) => { const l = (O.side || []); return l.length ? '<br><span style="opacity:.8;font-size:.88em">Доп.: ' + l.map((q) => (q.done ? '<span style="color:#9fdc7a">✔ ' : q.fail ? '<span style="color:#ff7a5c">✖ ' : '<span>○ ') + (q.s || q.n) + (q.pos && !q.done && !q.fail ? ' ' + Math.round(Math.hypot(q.pos.x - PL.pos.x, q.pos.z - PL.pos.z)) + ' м' : '') + '</span>').join(' · ') + '</span>' : ''; };
// нож: подойти со спины к ничего не подозревающему
function knifeT(O) {
  let b = null, bd = 2.7; for (const u of units) {
    if (u.team === B.side || !u.alive || u.veh || u.cap || u === O.vip || u.surrendered) continue; const d = Math.hypot(u.pos.x - PL.pos.x, u.pos.z - PL.pos.z); if (d > bd || Math.abs(u.pos.y - PL.pos.y) > 1.6) continue;
    if (u.state !== 'camp' && Math.abs(angDiff(faceYaw(PL.pos.x - u.pos.x, PL.pos.z - u.pos.z), u.yaw)) < 1.15) continue; if (!O.quiet && TK.r.has(PL) && B.t - TK.r.get(PL).t < 4) continue; b = u; bd = d;
  }
  return b;
}
function knifeGo(O, u) {
  if (B.t < (O.knT || 0)) return; O.knT = B.t + 1.1; P.yaw += angDiff(faceYaw(u.pos.x - PL.pos.x, u.pos.z - PL.pos.z), P.yaw) * 0.8; SHAKE.a += 0.02; if (SS.VM) SS.VM.selT = 1;
  SS.sfx('rustle', 0.7); SS.sfx('gear1', 0.35, 0.08); B.curWeap = 'knife'; hurtHuman(u, 400, 'player', new V3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw))); O.knifed = (O.knifed || 0) + 1; if (O.shouter === u) { O.shouter = null; feed('Часовой снят ножом — тревоги нет', 'me'); } else feed('Снят ножом', 'me');
}
function bodyT() { let b = null, bd = 2.4; for (const u of units) if (!u.alive && u.team !== B.side && !u.hid && !u.pow) { const d = Math.hypot(u.pos.x - PL.pos.x, u.pos.z - PL.pos.z); if (d < bd) { bd = d; b = u; } } return b; }
function bodyHide(u) { u.hid = true; for (const s of [0, 1]) { const m = opMesh(bushGeo, lamV, u.pos.x + (s ? 0.35 : -0.3), u.pos.z + (s ? 0.2 : -0.25), u.yaw + s * 1.4); m.scale.set(0.72, 0.42, 0.8); } feed('Тело замаскировано — патруль его не найдёт', 'me'); }
// камень: часовой идёт проверить шум
function opStone() {
  const O = B.op; if (!O || !PL.alive || PL.downed || B.over || B.veh) return;
  if (!O.quiet) { feed('Тревога уже поднята — отвлекать некого', 'bad'); return; }
  if (!(O.stones > 0)) { feed('Камни кончились', 'bad'); return; } if (O.rk || B.t < (O.stT || 0)) return;
  O.stones--; O.stT = B.t + 1.5; const v = new V3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(16); v.y += 4.2; const m = opMesh(opG.rock, lamV, 0, 0, 0); m.position.copy(camera.position).addScaledVector(v, 0.03); O.rk = { m, v }; SS.sfx('rustle', 0.5); updateArtBtn();
}
function rockTick(O, dt) {
  const r = O.rk; if (!r) return; const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
  for (let i = 0; i < n; i++) { r.v.y -= 9.8 * h; r.m.position.addScaledVector(r.v, h); const y = terrainH(r.m.position.x, r.m.position.z); if (r.m.position.y < y + 0.04 || staticHit(camera.position, r.m.position) != null) { r.m.position.y = Math.max(y + 0.04, y); O.rk = null; opHear(O, r.m.position.clone()); return; } }
}
function opHear(O, p) {
  SS.sfx('metal', clamp(0.5 - p.distanceTo(PL.pos) * 0.01, 0.08, 0.4)); if (!O.quiet) return;
  const l = units.filter((u) => u.team !== B.side && u.alive && !u.veh && !u.cap && u.state !== 'camp' && u !== O.shouter && !u.inv && Math.hypot(u.pos.x - p.x, u.pos.z - p.z) < 26).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p)).slice(0, 2);
  if (!l.length) { feed('Камень упал — никто не услышал', 'bad'); return; }
  l.forEach((u, i) => { if (!u.wspd) { u.wspd = u.speed; u.speed = 1.7; } u.inv = { t: B.t + 4.5 + Math.hypot(u.pos.x - p.x, u.pos.z - p.z) / 1.6, y: u.yaw }; if (u.patrol) u.patrol.wait = u.inv.t; const a = i * 2.2; sendTo(u, null, 0.4 + i * 0.5, new V3(p.x + Math.cos(a) * 1.2 * i, 0, p.z + Math.sin(a) * 1.2 * i), true); });
  feed(l.length > 1 ? 'Двое пошли проверить шум' : 'Часовой пошёл проверить шум', 'me');
}
function opWhiz(u, from) {
  if (u.inv || u.cap || u.veh || u === B.op.shouter || B.t - (u.whzT || -99) < 12) return; u.whzT = B.t;
  const d = Math.hypot(from.x - u.pos.x, from.z - u.pos.z) || 1, k = Math.min(12, d * 0.4), a = rnd(-0.5, 0.5), dx = (from.x - u.pos.x) / d, dz = (from.z - u.pos.z) / d;
  u.inv = { t: B.t + 9, y: u.yaw }; if (u.patrol) u.patrol.wait = u.inv.t; if (u.state === 'camp') u.state = 'pos';
  sendTo(u, null, 0.6, new V3(u.pos.x + (dx * Math.cos(a) - dz * Math.sin(a)) * k, 0, u.pos.z + (dz * Math.cos(a) + dx * Math.sin(a)) * k), true);
  if (B.t - (B.op.whzS || -99) > 8) { B.op.whzS = B.t; feed('Пуля прошла рядом — часовой насторожился', 'bad'); }
}
function invTick() { for (const u of units) if (u.inv && u.alive && B.t > u.inv.t) { u.inv = null; if (!u.patrol && u.home) sendTo(u, u.home, 0, null, true); } }
function stealthAct(O) {
  const k = knifeT(O); if (k) return { t: 'НОЖ', go: () => knifeGo(O, k) };
  return null;
}
const hideAct = (O) => { if (!O.quiet) return null; const u = bodyT(); return u ? { t: 'СПРЯТАТЬ', go: () => opDo(O, 2.2, 'Прячете тело', () => bodyHide(u)) } : null; };
// подкрепление противника пешком
function opReinf(name, x, z, comp, tactic) {
  const g = { id: 'rf' + squads.length, team: 'r', name, members: [], phase: 'deploy', route: [], wi: 0, turn: 0, smoked: true, order: 'hold', tactic: tactic || 'front' };
  comp.forEach((c, i) => { const px = x + (i - comp.length / 2) * 5, pz = z + (i % 2) * 5, u = makeUnit('r', c, new V3(px, terrainH(px, pz), pz), Math.PI); u.squad = g; u.nvg = B.op.diff > 0; g.members.push(u); }); squads.push(g); return g;
}
const opAt = (x, z) => new V3(x, terrainH(x, z), z);
const pickN = (a, n) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const opGrp = (name) => { const g = { id: 'g' + squads.length, team: 'r', name, members: [], phase: 'hold', static: true, route: [], wi: 0, turn: 0, order: 'hold' }; squads.push(g); return g; };
const mapDot = (c, x, y, col) => { c.fillStyle = col; c.fillRect(x - 4, y - 4, 8, 8); }, mapRing = (c, x, y, col, r) => { c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r || 7, 0, TAU); c.stroke(); };

const OPS = {
  ambush: {
    name: 'Засада на колонну', brief: 'По грунтовке пойдёт колонна. Заминируйте колею, вернитесь на гребень и ждите. Группа откроет огонь вместе с вами или по подрыву. Прорваться должно не больше одной машины.',
    note: 'Восемь человек на гребне в ста метрах от дороги. Есть сорок секунд до выхода колонны: заложите радиофугас и мины в колею и займите позицию. Первой бейте головную или замыкающую — остальные встанут. С машин спешится десант.',
    bonusT: 'уничтожены все машины', bonus: (O) => O.esc === 0 && O.dead >= O.vs.length,
    roles: { rpg: { n: 'Гранатомётчик', w: ['rpg', 'ak', 'pya'], gren: 2, kits: 2, rockets: 7 }, ptrk: { n: 'Расчёт ПТРК', w: ['ptrk', 'ak', 'pya'], gren: 1, kits: 2, rockets: 2 }, mg: { n: 'Пулемётчик', w: ['pkm', 'rpg', 'pya'], gren: 2, kits: 2, rockets: 2 }, sniper: { n: 'Снайпер', w: ['ksvk', 'vss', 'rpg'], gren: 1, kits: 2, rockets: 2 }, rifle: { n: 'Стрелок', w: ['ak', 'gp25', 'rpg', 'pya'], gren: 3, kits: 2, rockets: 3 } },
    setup() {
      const O = B.op; B.wm = { name: 'Дорога', h: [-120, -1060], r: [-700, -1370] }; O.yaw = 0; O.vs = []; O.esc = 0; O.dead = 0; O.goT = 40; O.rally = new V3(-110, terrainH(-110, -1010), -1010);
      roadBuild(O);
      const X = [-205, -178, -150, -122, -92, -64, -38], cls = ['mg', 'rpg', 'rifle', 'lead', 'rpg', 'medic', O.diff < 1 ? 'rpg' : 'sniper'];
      const list = X.map((x, i) => { const z = -1170 + (i % 2) * 5, s = opCell(x, z, 0), u = makeUnit('h', cls[i], s.pos, 0); opPut(u, s); if (cls[i] === 'rpg') u.vet = true; return u; });
      opSquad(list, 'Засада'); addCrate(-124, -1150, 0.2, true); addCrate(-60, -1152, -0.3, true);
      const kinds = pickN([[['tigr', 'btr', 'tigr'], ['btr', 'tigr', 'tigr'], ['tigr', 'tigr', 'bmp']], [['tigr', 'btr', 'btr', 'bmp'], ['btr', 'tigr', 'bmp', 'btr'], ['bmp', 'btr', 'tigr', 'btr']], [['tigr', 'bmp', 'btr', 'btr', 'bmp'], ['btr', 'tigr', 'bmp', 'btr', 'bmp']]][O.diff], 1)[0], ps = [[2, 4, 3], [2, 5, 4, 3], [3, 4, 5, 5, 4]][O.diff];
      kinds.forEach((k, i) => convoyVeh(O, k, i, 2 + (kinds.length - 1 - i) * 8, ps[i]));
      PL.atm = 3; O.need = kinds.length - 1; O.ied = 1; opProps();
      { const c = O.vs[pickN(O.vs.map((v, i) => i).slice(1), 1)[0]]; c.cmd = true; O.cmdV = c; }
      O.side = [{ k: 'docs', n: 'Обыскать подбитую командирскую машину', s: 'документы' }, { k: 'fast', n: 'Выбить две машины за первые 20 секунд', s: 'две за 20 с' }];
      const me = opCell(-108, -1172, 0, { len: 5 }); me.used = PL;
      return new V3(me.pos.x, 0, me.pos.z + 0.3);
    },
    start(O) { PL.atm = 3; feed('Радиофугас и противотанковые мины: ' + PL.atm + '. Из окопа — кнопка «ВЫЛЕЗТЬ», на дороге — «ФУГАС» и «МИНА»', 'me'); },
    alarm(O, why) { O.hotT = B.t; opVolley(O, (why === 'shot' && !O.fired ? 0.35 : 1) * [1.7, 1.1, 0.9][O.diff]); cmdSay(why === 'mine' ? 'Подрыв! Огонь по колонне!' : O.seen ? 'Нас заметили! Огонь по колонне!' : 'Огонь! Бить головную и замыкающую!'); },
    act(O) {
      const rd = O.quiet ? roadD(O, PL.pos)[0] : 99;
      if (O.ied && rd < 5) return { t: 'ФУГАС', go: () => opDo(O, 3, 'Закладываете фугас', () => { O.ied = 0; const f = 1.2, x = PL.pos.x - Math.sin(P.yaw) * f, z = PL.pos.z - Math.cos(P.yaw) * f; O.iedM = opMesh(opG.ied, lamV, x, z, P.yaw); feed('Радиофугас заложен. Кнопка «ПОДРЫВ» — когда машина будет над ним', 'me'); }) };
      if (PL.atm > 0 && rd < 5) return { t: 'МИНА ×' + PL.atm, go: opMine };
      const c = O.cmdV, sd = sideGet(O, 'docs'); if (sd && !sd.done && !sd.fail && vOut(c) && !c.opV.esc && Math.abs(c.sp) < 1 && Math.hypot(c.pos.x - PL.pos.x, c.pos.z - PL.pos.z) < 6) return { t: 'ОБЫСК', go: () => opDo(O, 3.5, 'Обыскиваете машину', () => { sideDone(O, 'docs'); feed('Документы штаба у вас', 'me'); }) };
      if (O.iedM) { const p = O.iedM.position; if (Math.hypot(p.x - PL.pos.x, p.z - PL.pos.z) > 22) { const v = O.vs.filter((q) => q.alive).map((q) => Math.hypot(q.pos.x - p.x, q.pos.z - p.z)).sort((a, b) => a - b)[0]; return { t: v < 6 ? 'ПОДРЫВ!' : 'ПОДРЫВ', go: () => { const m = O.iedM; O.iedM = null; m.visible = false; SS.sfx('click', 0.8); explode(m.position.clone().setY(m.position.y + 0.5), 4, { by: 'player', owner: PL, weap: 'charge' }); for (const q of O.vs) { const d = Math.hypot(q.pos.x - m.position.x, q.pos.z - m.position.z); if (q.alive && d < 7) { q.sys.whl = Math.min(q.sys.whl, 0.1); vehDamage(q, 260 * (1 - d / 9), 'player', PL); } } if (O.quiet) { opFreeFire(0); opAlarm('mine'); } } }; } }
      return null;
    },
    tick(O) {
      const hot = !O.quiet, el = hot ? B.t - O.hotT : 0, N = O.path.length - 1;
      if (!O.goSaid && B.t > O.goT) { O.goSaid = true; cmdSay('Колонна вышла. Всем замереть, без команды не стрелять!'); }
      let lead = 0;
      for (const v of O.vs) {
        const V = v.opV; if (v.alive && !V.esc) lead = Math.max(lead, V.i);
        if (O.quiet && (!v.alive || v.hp < v.K.hp * 0.96)) { opFreeFire(0); opAlarm('mine'); return; }
        if (!hot || !v.alive || V.esc) continue;
        if (V.hot0 == null) {   // решение экипажа на контакт: головной прорывается, остальные встают и спешивают десант
          V.hot0 = 1; const hurt = v.sys.eng < 0.4 || v.sys.whl < 0.4;
          V.mode = !hurt && (V.k === 0 || V.i * 4 > 745) ? 'run' : 'halt'; V.goT = B.t + 34 + V.k * 6 + rnd(0, 8);
          if (V.mode === 'halt' && v.smk > 0 && el < 12 && Math.random() < 0.5) V.smkT = B.t + rnd(3, 6);
        }
        if (V.smkT && B.t > V.smkT) { V.smkT = 0; vehSmoke(v); }
        if (V.mode === 'halt') { convoyDrop(v); if (B.t > V.goT && v.crew.drive && v.sys.eng > 0.3 && v.sys.whl > 0.3) { V.mode = 'run'; feed(v.K.name + ' пытается прорваться!', 'bad'); } }
        else if (V.mode === 'run' && (v.sys.eng < 0.3 || v.sys.whl < 0.3 || (V.stk = (Math.abs(v.sp) < 0.8 ? (V.stk || 0) + 1 / 60 : 0)) > 14)) { V.mode = 'halt'; V.goT = B.t + 25; V.stk = 0; }
      }
      // колонна входит в зону — группа открывает огонь, даже если игрок медлит
      if (O.quiet && lead * 4 > 690) { opFreeFire(0); opAlarm('time'); }
      for (const v of O.vs) if (v.alive && !v.opV.esc && v.opV.i >= N - 3) { v.opV.esc = true; O.esc++; feed(v.K.name + ' прорвался! Ушло машин: ' + O.esc, 'bad'); const gone = [v.crew.drive, v.crew.gun, ...v.pass].filter((u) => u && u !== PL); vehRemove(v); gone.forEach((u) => { if (units.includes(u)) removeUnit(u); }); }
    },
    slow(O) {
      let d = 0; for (const v of O.vs) if (!v.opV.esc && vOut(v)) { d++; if (!v.opV.outS) { v.opV.outS = true; feed((v.alive ? v.K.name + ' брошен экипажем' : v.K.name + ' уничтожен') + ' · ' + d + ' из ' + O.vs.length, 'me'); } }
      O.dead = d; { const q = sideGet(O, 'fast'), c = sideGet(O, 'docs'); if (O.hotT && !q.done && !q.fail) { if (d >= 2) sideDone(O, 'fast'); else if (B.t - O.hotT > 20) q.fail = true; } if (O.cmdV.opV.esc && !c.done) c.fail = true; else if (vOut(O.cmdV)) c.pos = O.cmdV.pos; }
      if (O.hotT && O.diff && !O.qrf && B.t - O.hotT > 80) { O.qrf = true; opReinf('Группа из хвоста колонны', -420, -1400, ['lead', 'rifle', 'mg', 'rifle', 'medic', 'rifle'].slice(0, 2 + 2 * O.diff), 'flankL'); feed('С запада подходит пехота противника', 'bad'); }
      if (O.esc >= 2) { endBattle(false, 'Колонна прорвалась', true); return; }
      const left = units.filter((u) => u.team === 'r' && u.alive && !u.evac && !u.surrendered).length;
      if (d + O.esc >= O.vs.length || d >= O.need) {
        const open = O.vs.some((v) => !v.opV.esc && !vOut(v));
        if (!O.done) { O.done = true; O.doneT = B.t; cmdSay(open ? 'Дело сделано! Добейте последнюю машину или отходите к точке сбора на юге.' : 'Колонна разбита! Добейте десант или отходите к точке сбора на юге.'); }
        B.obj2 = { pos: O.rally, text: 'Точка сбора' };
        const dq = sideGet(O, 'docs'), wait = !dq.done && !dq.fail && PL.alive && B.t - O.doneT < 80; if (wait && !open && !O.dSaid) { O.dSaid = true; feed('Можно обыскать командирскую машину: ' + O.cmdV.K.name + '. Или сразу к точке сбора', 'me'); }
        if (!open && !O.runS && B.t - O.doneT > 95 && left > 2) { O.runS = true; feed('Остатки колонны отходят на восток. Можно не преследовать', 'me'); }
        if ((!open && !wait && (left <= 2 || B.t - O.doneT > 125)) || (PL.alive && PL.pos.distanceTo(O.rally) < 14)) { O.won = true; endBattle(true, 'Колонна разбита', true); }
      } else B.obj2 = null;
    },
    hud(O) {
      const t = O.goT - B.t; if (O.quiet) { const v = O.vs[0], d = Math.round(Math.hypot(v.pos.x + 120, v.pos.z + 1260)); return '◆ Засада на колонну<br>' + (t > 0 ? 'Колонна выйдет через <b>' + Math.ceil(t) + ' с</b>' : 'До зоны огня <b>' + d + ' м</b>') + (PL.atm > 0 ? ' · мин: <b>' + PL.atm + '</b>' : ''); }
      return (O.done ? '✔ ' : '◆ ') + 'Машин выбито <b>' + O.dead + '/' + O.vs.length + '</b>' + (O.esc ? ' · <span style="color:#ff7a5c">ушло ' + O.esc + '</span>' : '') + (O.done ? '<br>▶ Добейте остатки или к точке сбора · ' + Math.round(PL.pos.distanceTo(O.rally)) + ' м' : '');
    },
    map(O, c, X, Y) { c.strokeStyle = 'rgba(214,190,140,.8)'; c.lineWidth = 2; c.beginPath(); O.path.forEach((p, i) => { if (i % 4) return; if (!i) c.moveTo(X(p.x), Y(p.z)); else c.lineTo(X(p.x), Y(p.z)); }); c.stroke(); },
    sum: (O) => 'Машин выбито: ' + O.dead + ' из ' + O.vs.length + ', ушло: ' + O.esc,
  },
  raid: {
    name: 'Ночная диверсия', stealth: true, night: true, brief: 'Ночь. Скрытно выйти к деревне и заложить заряды на трёх объектах. Подорвать всё разом и уйти к точке эвакуации.',
    note: 'Четверо с бесшумными «Винторезами» против гарнизона. Крадитесь и ползите: шкала заметности подскажет, когда замереть. Снимайте часовых по одному, тела прячьте. Объекты и точка высадки каждый раз разные. «КАМЕНЬ» отвлекает, «НОЖ» работает со спины, кусты прячут. Своя группа стреляет только вместе с вами.',
    bonusT: 'заряды заложены без тревоги', bonus: (O) => !!O.ghost,
    roles: { rifle: { n: 'Разведчик (ВСС, АК)', w: ['vss', 'ak', 'pya'], gren: 2, kits: 3 }, mg: { n: 'Прикрытие (ВСС, ПКМ)', w: ['vss', 'pkm', 'pya'], gren: 1, kits: 2 }, rpg: { n: 'Гранатомётчик (ВСС, РПГ)', w: ['vss', 'rpg', 'pya'], gren: 1, kits: 2, rockets: 3 } },
    setup() {
      const O = B.op; opProps(); B.wm = { name: 'Деревня противника', h: [-190, -1640], r: [0, -2040] };
      const at = opAt, D = O.diff, y = faceYaw, east = Math.random() < 0.4, sx = east ? 236 : -190, sz = east ? -1700 : -1650; O.yaw = east ? faceYaw(-150, -260) : faceYaw(100, -280);
      const list = ['lead', 'rifle', 'medic'].map((c, i) => { const p = at(sx - 6 + i * 5, sz - 2 + (i % 2) * 4), u = makeUnit('h', c, p, O.yaw); u.wp = W_('vss'); u.mag = 20; u.vog = 0; u.gren = 1; u.nvg = true; u.vet = true; u.crouch = u.crouchT = 1; return u; });
      opSquad(list, 'Группа').order = 'follow';
      // пять возможных объектов, в каждом выходе — три
      const pool = [
        { kind: 'mortar', n: 'Миномётная батарея', s: 'Батарея', pos: at(-86, -1919), mk: [[mortarGeo, -90.5, -1920, Math.PI], [mortarGeo, -81.5, -1920, Math.PI], [crateGeo, -86, -1917.5, 0.3]], bag: [-86, -1924.5, 0, 6], g: [['rifle', -94, -1914, -1, 0.6], ['rifle', -76, -1916, 0.5, 1], ['mg', -86, -1927, -0.4, -1]] },
        { kind: 'depot', n: 'Склад боеприпасов', s: 'Склад', pos: at(-8, -2025), mk: [[depotGeo, -8, -2027, 0]], g: [['rifle', -13, -2022, -0.7, 1], ['rifle', -2, -2030, 1, -0.5], ['rifle', -8, -2034, -1, -0.6]] },
        { kind: 'mast', n: 'Мачта связи', s: 'Мачта', pos: at(150, -1955), mk: [[mastGeo, 150, -1957, 0.3]], bag: [145.6, -1957, Math.PI / 2, 4], g: [['rifle', 153, -1950, 0.2, 1], ['lead', 144, -1962, -1, -0.4], ['rifle', 158, -1960, 1, -0.3]] },
        { kind: 'depot', n: 'Топливный пункт', s: 'Топливо', pos: at(98, -2027), mk: [[opG.fuel, 98, -2029.5, 0.1]], g: [['rifle', 92, -2022, -0.6, 1], ['rifle', 104, -2032, 1, -0.4], ['rifle', 97, -2036, -0.3, -1]] },
        { kind: 'mast', n: 'Станция помех', s: 'Помехи', pos: at(-124, -2010), mk: [[opG.radar, -124, -2012, 0.2]], bag: [-129.5, -2012, Math.PI / 2, 4], g: [['rifle', -119, -2005, 0.3, 1], ['rifle', -130, -2016, -1, -0.2], ['lead', -122, -2018, 0.4, -1]] }];
      O.tg = pickN(pool, 3).sort((p, q) => p.pos.x - q.pos.x); O.tg.forEach((t) => { t.mesh = t.mk.map(([g, x, z, a]) => opMesh(g, lamV, x, z, a)); if (t.bag) bagWall(t.bag[0], t.bag[1], t.bag[2], t.bag[3], 0.8, terrainH(t.bag[0], t.bag[1])); const g = opGrp('Охрана: ' + t.n); t.g.slice(0, (t.kind === 'depot' ? 2 : 1) + (D > 1 ? 1 : 0) + (D && t.kind !== 'depot' ? 1 : 0)).forEach(([c, x, z, dx, dz]) => opGuard(c, x, z, y(dx, dz), g)); });
      opPatrol('Патруль «Запад»', [[-125, -1893], [-40, -1888], [48, -1890], [82, -1935], [60, -1965], [-60, -1968], [-120, -1960]], 2);
      opPatrol('Патруль «Восток»', [[92, -1990], [88, -2060], [-86, -2064], [-92, -1998], [-20, -1986]], 2);
      if (D > 0) opPatrol('Патруль «Мачта»', [[196, -1920], [118, -1918], [112, -1985], [192, -1992]], D > 1 ? 3 : 2);
      { const g = opGrp('Отдыхающая смена'); g.static = false; g.smoked = true; g.phase = 'deploy'; O.fire = at(22, -1978); ['rifle', 'mg', 'medic', 'rifle', 'rpg'].slice(0, 3 + D).forEach((c, i) => { const a = i * TAU / (3 + D), p = at(O.fire.x + Math.cos(a) * 2.4, O.fire.z + Math.sin(a) * 2.4), u = makeUnit('r', c, p, y(O.fire.x - p.x, O.fire.z - p.z)); u.state = 'camp'; u.squad = g; g.members.push(u); }); fires.push({ pos: O.fire.clone(), t: 1e6, acc: 0 }); }
      for (const u of units) if (u.team === 'r') { u.nvg = D > 1; u.vog = 0; if (u.gren > 1) u.gren = 1; }
      for (const [x, z] of [[-140, -1870], [-108, -1902], [-60, -1896], [-20, -1905], [30, -1900], [70, -1912], [118, -1935], [70, -1990], [118, -2010], [-70, -1975], [-104, -1985], [-30, -1990], [172, -1935], [-140, -1990], [130, -1890], [180, -1850], [-170, -1820], [-100, -1840]]) opMesh(bushGeo, lamV, x + rnd(-5, 5), z + rnd(-5, 5), rnd(0, 6));
      O.ex = east ? at(-205, -1700) : at(EXFIL[0], EXFIL[1]);
      const T = at(33, -1972), C = at(-34, -1956); opMesh(opG.table, lamV, T.x, T.z, 0.5); const mm = opMesh(opG.map, lamV, T.x, T.z, 0.5); opMesh(opG.cable, lamV, C.x, C.z, -0.3);
      O.side = [{ k: 'map', n: 'Забрать карту со стола у костра', s: 'карта', pos: T, t: 'КАРТА', dur: 2, say: 'Забираете карту', fn: () => { mm.visible = false; O.intel = true; feed('На карте отмечены посты и патрули', 'me'); } }, { k: 'cable', n: 'Перерезать кабель связи', s: 'кабель', pos: C, t: 'КАБЕЛЬ', dur: 3, say: 'Режете кабель', fn: () => { O.noRf = true; feed('Связи нет: подкрепление не вызовут', 'me'); } }];
      return new V3(sx, 0, sz);
    },
    start(O) { SS.setVision('nvg'); feed('Нажмите «ЗАРЯД» у цели (4 с). Подрыв — той же кнопкой, когда отойдёте на 25 м', 'me'); },
    alarm(O, why) { if (!O.tg.some((t) => t.blown)) siren(); cmdSay((O.tg.some((t) => t.blown) ? 'Гарнизон поднят по тревоге!' : 'Тревога в деревне! ' + why + '.') + ' Работаем быстро и уходим к точке эвакуации.'); O.reinf = B.t + (O.diff > 1 ? 45 : 65); O.flT = B.t + 6; for (const u of units) if (u.team === 'r' && u.alive && u.pos.distanceTo(PL.pos) < 80) know(u, PL, 0.6); },
    act(O) {
      const kn = stealthAct(O); if (kn) return kn;
      const t = O.tg.find((q) => !q.set && !q.blown && q.pos.distanceTo(PL.pos) < 4.2);
      if (t) return { t: 'ЗАРЯД', go: () => {
        if (O.pl) return; const p0 = PL.pos.clone(), done = () => { O.pl = false; if (!B.op || !PL.alive || PL.downed || t.set) return; if (PL.pos.distanceTo(p0) > 2.5) { feed('Заряд не поставлен: вы отошли', 'bad'); return; }
          t.set = true; const m = opMesh(chargeGeo, lamV, t.pos.x + clamp(PL.pos.x - t.pos.x, -1, 1) * 0.6, t.pos.z + clamp(PL.pos.z - t.pos.z, -1, 1) * 0.6, P.yaw); t.cm = m; SS.sfx('magIn', 0.6);
          const n = O.tg.filter((q) => q.set || q.blown).length; if (n === O.tg.length && O.quiet) O.ghost = true; feed(t.n + ': заряд установлен (' + n + ' из ' + O.tg.length + ')', 'me'); if (n === O.tg.length) cmdSay('Все заряды на месте. Отойти и подорвать!'); };
        O.pl = true; O.plT = B.t + 6; if (!SS.startAction || !SS.startAction('bandage', 4, done, 0.96)) { O.pl = false; feed('Сначала закончите перезарядку / действие', 'me'); } else feed('Ставите заряд… (4 с)', 'me');
      } };
      const sd = sideAct(O) || hideAct(O); if (sd) return sd;
      const set = O.tg.filter((q) => q.set); if (!set.length) return null;
      const dm = Math.min(...set.map((q) => q.pos.distanceTo(PL.pos)));
      if (dm > 25 && (!nextT(O) || !O.quiet || dm > 45)) return { t: 'ПОДРЫВ ×' + set.length, go: () => { feed('Подрыв!', 'me'); SS.sfx('click', 0.8); set.forEach((q, i) => setTimeout(() => { if (B.op === O && B.active && q.set) opBlow(q, i); }, 250 + i * 550)); } };
      return null;
    },
    brain(O) {
      if (O.reinf && B.t > O.reinf) {
        O.reinf = 0; if (O.noRf) return; const g = { id: 'rf', team: 'r', name: 'Подкрепление', members: [], phase: 'deploy', route: [], wi: 0, turn: 0, smoked: true, order: 'hold', tactic: 'front' }, n = 4 + O.diff * 2;
        for (let i = 0; i < n; i++) { const x = -30 + i * 6, z = -2120; const u = makeUnit('r', ['lead', 'rifle', 'mg', 'rifle', 'rifle', 'medic', 'rifle', 'rpg'][i], new V3(x, terrainH(x, z), z), Math.PI); u.squad = g; u.nvg = O.diff > 0; g.members.push(u); }
        squads.push(g); feed('С севера подходит подкрепление противника', 'bad');
      }
      if (O.flT && B.t > O.flT && !FL.on) { const k = [...TK.r.entries()].find(([e, q]) => e.isPlayer && B.t - q.t < 30); if (k) { launchFlare(k[1].pos, 'r'); feed('Противник пустил осветительную ракету — залечь!', 'bad'); } O.flT = B.t + rnd(28, 40); }
    },
    tick() {},
    slow(O) {
      const left = O.tg.filter((t) => !t.blown).length, t = nextT(O);
      if (O.blown !== O.tg.length - left) { O.blown = O.tg.length - left; if (O.blown) opLoud(PL.pos); if (O.blown && O.quiet) opAlarm('Взрыв'); if (!left) cmdSay('Все цели уничтожены! Уходим к точке эвакуации.'); }
      if (!left) { B.obj2 = { pos: O.ex, text: 'Точка эвакуации' }; if (PL.alive && !PL.downed && Math.hypot(PL.pos.x - O.ex.x, PL.pos.z - O.ex.z) < 14) { O.won = true; endBattle(true, 'Диверсия выполнена', true); } }
      else B.obj2 = t ? { pos: t.pos, text: t.n } : { pos: O.ex, text: 'Подорвать с безопасного расстояния' };
      if (!O.exS && !left && PL.alive && PL.pos.distanceTo(O.ex) < 220) { O.exS = true; makeSmoke(new V3(O.ex.x + 6, terrainH(O.ex.x + 6, O.ex.z + 6), O.ex.z + 6), 7, 60, 0, true); }
    },
    hud(O) {
      const p = B.obj2; return O.tg.map((t) => '<span style="color:' + (t.blown ? '#9fdc7a' : t.set ? '#f2c94c' : 'inherit') + '">' + (t.blown ? '✔' : t.set ? '●' : '○') + ' ' + t.s + '</span>').join(' &nbsp;') + (p ? '<br>▶ ' + p.text + ' · ' + Math.round(p.pos.distanceTo(PL.pos)) + ' м' : '');
    },
    map(O, c, X, Y) {
      for (const t of O.tg) { const x = X(t.pos.x), y = Y(t.pos.z); c.fillStyle = t.blown ? '#7d8a6f' : t.set ? '#f2c94c' : '#ff8a4a'; c.fillRect(x - 4, y - 4, 8, 8); }
      const x = X(O.ex.x), y = Y(O.ex.z); c.strokeStyle = '#7ff0ff'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.stroke();
    },
    sum: (O) => 'Целей уничтожено: ' + O.tg.filter((t) => t.blown).length + ' из ' + O.tg.length + '<br>Тревога: ' + (O.quiet ? 'не поднята' : O.ghost ? 'только после закладки зарядов' : O.why || 'поднята'),
  },
  rescue: {
    name: 'Сбитый экипаж', open: true, brief: 'Наш вертолёт сел на вынужденную севернее реки. Дойти до лётчиков раньше противника и держаться, пока не подойдёт БТР. Затем прикрыть его отход к переправе.',
    note: 'Семь бойцов и двое лётчиков у горящей машины. Противник прочёсывает поле группами с трёх сторон. БТР за экипажем придёт через четыре минуты; если его подобьют — выводите лётчиков пешком.',
    bonusT: 'вывезены оба лётчика', bonus: (O) => O.saved >= 2,
    roles: { mg: { n: 'Пулемётчик', w: ['pkm', 'rpg', 'pya'], gren: 2, kits: 2, rockets: 2 }, rifle: { n: 'Стрелок', w: ['ak', 'gp25', 'rpg', 'pya'], gren: 3, kits: 2, rockets: 2 }, medic: { n: 'Санитар', w: ['ak', 'saiga', 'pya'], gren: 2, kits: 6 }, sniper: { n: 'Снайпер', w: ['svd', 'vss', 'pya'], gren: 1, kits: 2 }, ags: { n: 'Расчёт АГС-17', w: ['ags17', 'ak', 'pya'], gren: 1, kits: 2 } },
    setup() {
      const O = B.op, at = (x, z) => new V3(x, terrainH(x, z), z), W = at(18, -1128); O.W = W; O.exit = at(34, -858); B.wm = { name: 'Место посадки', h: [W.x, W.z], r: [20, -1540] }; O.yaw = 0; O.saved = 0;
      const v = vehMake('heli', 'h', W.clone(), 0.9); v.alive = false; v.deadT = 1e9; v.hp = 0; v.land = true; O.wreck = v; v.disc.visible = v.tdisc.visible = false; v.roll = 0.17; v.pitch = -0.07; v.pos.y -= 0.35; heliPose(v); v.g.traverse((m) => { if (m.isMesh) m.material = wreckMat; });
      fires.push({ pos: at(W.x + 2.5, W.z - 1.5).setY(W.y + 1.2), t: 1e6, acc: 0 });
      // оборона вокруг машины: ячейки полукольцом к северу, лётчики — за корпусом
      O.cells = [[-17, -5, 0.75], [-9, -13, 0.35], [0, -15, 0], [9, -13, -0.35], [18, -6, -0.75], [-19, 6, 1.35], [20, 6, -1.35]].map(([dx, dz, a]) => { const x = W.x + dx, z = W.z + dz, cv = bagWall(x, z, a, 2.6, 0.95, terrainH(x, z)), q = (dx * cv.n.x + dz * cv.n.z) > 0 ? -1 : 1; let b = null, bd = 1e9; for (const t of ['h', 'r']) for (const sp of cv.pts[t]) { const d = Math.hypot(sp.pos.x - x - cv.n.x * q * 0.95, sp.pos.z - z - cv.n.z * q * 0.95); if (d < bd) { bd = d; b = sp; } } b.pp = true; return b; });
      const pw = [[-5, 2.2], [6, 2.2]].map(([dx, dz]) => { const cv = bagWall(W.x + dx, W.z + dz, 0, 2.4, 0.95, terrainH(W.x + dx, W.z + dz)); const q = cv.pts.h[1]; q.pp = true; return q; });
      const pg = { id: 'pil', team: 'h', name: 'Экипаж', members: [], static: true, order: 'hold' };
      O.pilots = [0, 1].map((i) => { const u = makeUnit('h', i ? 'rifle' : 'lead', pw[i].pos, 0); opPut(u, pw[i]); u.pilot = true; u.name = i ? 'штурман' : 'командир экипажа'; u.gren = 0; u.vog = 0; u.smokes = 1; u.hp = [100, 85, 70][O.diff]; u.squad = pg; pg.members.push(u); return u; });
      squads.push(pg);
      const list = ['lead', 'mg', 'medic', 'rifle', 'rpg', 'rifle'].map((c, i) => { const u = makeUnit('h', c, at(14 + i * 5, -884 + (i % 2) * 5), 0); u.vet = i < 2; return u; });
      opSquad(list, 'Группа').order = 'follow'; addCrate(W.x + 4, W.z + 9, 0.4, true); addCrate(W.x - 6, W.z + 10, -0.2, true);
      opProps(); const B1 = at(W.x - 2.5, W.z + 3.2);
      O.side = [{ k: 'box', n: 'Снять секретную аппаратуру с вертолёта', s: 'аппаратура', pos: B1, r: 3.4, t: 'АППАРАТУРА', dur: 4, say: 'Снимаете аппаратуру' }, { k: 'blow', n: 'Подорвать вертолёт после эвакуации', s: 'подрыв', pos: at(W.x + 3.4, W.z + 2.6), r: 3, t: 'ЗАРЯД', dur: 4, say: 'Ставите заряд' }];
      { const q = O.side[1]; q.chk = () => !!O.wset; }
      O.wave = 0; O.waves = [[22, 95, 165, 222], [18, 85, 150, 210, 265], [15, 75, 135, 190, 245]][O.diff]; O.btrT = 225; O.st = 'hold';
      return new V3(28, 0, -876);
    },
    start(O) { feed('Лётчики отстреливаются у вертолёта. Бегом к ним — 250 м', 'me'); },
    spawn(O) {
      const k = O.wave++, dirs = [[20, -1540], [-330, -1330], [330, -1390], [-120, -1550], [180, -1540]], q = dirs[k % 5], n = 3 + O.diff + (k > 2 ? 1 : 0), comp = ['lead', 'rifle', 'mg', 'rifle', 'medic', 'rifle', 'sniper'];
      const g = { id: 'w' + k, team: 'r', name: 'Поисковая группа ' + (k + 1), members: [], phase: 'deploy', route: [], wi: 0, turn: 0, smoked: k % 2 === 0, order: 'hold', tactic: ['front', 'flankL', 'flankR', 'support', 'front'][k % 5] };
      for (let i = 0; i < n; i++) { const x = q[0] + (i - n / 2) * 6, z = q[1] + (i % 2) * 5, u = makeUnit('r', comp[i], new V3(x, terrainH(x, z), z), faceYaw(O.W.x - x, O.W.z - z)); u.squad = g; g.members.push(u); }
      squads.push(g); feed('Противник с ' + ['севера', 'северо-запада', 'северо-востока', 'севера', 'севера'][k % 5] + ' — группа ' + n + ' человек', 'bad');
      if (O.diff > 0 && k === 3 - (O.diff > 1 ? 1 : 0)) { const p = new V3(-60, 0, -1560); p.y = terrainH(p.x, p.z); const v = vehNear(O.diff > 1 ? 'btr' : 'tigr', 'r', p, Math.PI, 0); if (v) { vehCrewAdd(v, 'drive'); vehCrewAdd(v, 'gun'); v.crewed = true; v.opV = { foe: true }; feed('С ними ' + v.K.name + '!', 'bad'); } }
    },
    drive(O, v, dt) {
      const V = v.opV;
      if (V.foe) { const d = Math.hypot(v.pos.x - O.W.x, v.pos.z - O.W.z); vehGo(v, d > 150 ? O.W : null, dt, 140); return; }
      const g = O.st === 'come' ? O.stop : O.st === 'leave' ? O.exit : null; v.vmax = O.st === 'leave' ? 11 : 13; vehGo(v, g, dt, O.st === 'come' ? 5 : 2);
    },
    act(O) {
      const u = O.pilots.find((q) => q.down && !q.alive && !q.dead && !q.carrier && q.pos.distanceTo(PL.pos) < 3);
      if (!u) { const sb = O.side[0], sw = O.side[1], near = (q) => Math.hypot(q.pos.x - PL.pos.x, q.pos.z - PL.pos.z) < q.r;
        if (!sb.done && near(sb)) return { t: sb.t, go: () => opDo(O, 4, sb.say, () => sideDone(O, 'box')) };
        if (!O.wset && near(sw)) return { t: 'ЗАРЯД', go: () => opDo(O, 4, sw.say, () => { O.wset = true; sw.done = true; const p = O.wreck.pos; O.wcm = opMesh(chargeGeo, lamV, p.x + 1.4, p.z + 2.2, 0.4); feed('Заряд с таймером на вертолёте: сработает, когда экипаж уйдёт', 'me'); SS.sfx('magIn', 0.6); }) };
        return null; }
      if (O.pl) return null;
      return { t: 'ПОДНЯТЬ', go: () => { const done = () => { O.pl = false; if (B.op === O && PL.alive && !PL.downed && u.down && !u.dead) { reviveUnit(u, 45, PL); u.stab = false; } }; O.pl = true; O.plT = B.t + 5; if (!SS.startAction || !SS.startAction('bandage', 3, done, 0.95)) { O.pl = false; feed('Сначала закончите перезарядку / действие', 'me'); } else feed('Перевязываете лётчика… (3 с)', 'me'); } };
    },
    tick(O) { if (O.pl && B.t > O.plT) O.pl = false; for (const u of O.pilots) if (u.down && !u.dead) { u.stab = true; u.finT = B.t; } },
    slow(O) {
      if (!O.dug && PL.squad && (Math.hypot(PL.pos.x - O.W.x, PL.pos.z - O.W.z) < 32 || PL.squad.members.some((m) => m.alive && Math.hypot(m.pos.x - O.W.x, m.pos.z - O.W.z) < 26))) {
        O.dug = true; PL.squad.order = 'hold'; const fr = O.cells.slice(); for (const m of PL.squad.members) if (m.alive && !m.down && fr.length) { const i = m.cls === 'mg' ? Math.min(2, fr.length - 1) : 0, sp = fr.splice(i, 1)[0]; m.orderT = 0; sendTo(m, sp, rnd(0, 0.6), null, true); m.run = true; m.home = sp; }
        feed('Группа занимает круговую оборону', 'me');
      }
      const W0 = O.W, ps = O.pilots, alive = ps.filter((u) => !u.dead && (u.alive || u.down)); let v = O.btr;
      if (!alive.length) { endBattle(false, 'Экипаж погиб', true); return; }
      if (O.wave < O.waves.length && B.t > O.waves[O.wave] && units.filter((u) => u.team === 'r' && u.alive).length < 9 + O.diff * 2) O.def.spawn(O);
      if (O.st === 'hold' && B.t > O.btrT) {
        const p = new V3(O.exit.x + 6, 0, O.exit.z + 8); O.btr = vehNear('btr', 'h', p, 0, 0);
        if (O.btr) { const b = O.btr; vehCrewAdd(b, 'drive'); vehCrewAdd(b, 'gun'); b.crewed = true; b.opV = { own: true }; O.st = 'come'; O.stop = new V3(O.W.x + 3, 0, O.W.z + 17); v = b; cmdSay('БТР пошёл за экипажем. Держитесь!'); } else O.st = 'walk';
      }
      if (v && (O.st === 'come' || O.st === 'load' || O.st === 'leave') && (!v.alive || !v.crew.drive || v.sys.eng < 0.2 || v.sys.whl < 0.2)) {
        O.st = 'walk'; for (const u of v.pass.slice()) { v.pass.splice(v.pass.indexOf(u), 1); vehDismount(v, u, 1); }
        cmdSay('БТР подбит! Выводите лётчиков пешком к переправе.');
      }
      if (O.st === 'come' && Math.hypot(v.pos.x - O.stop.x, v.pos.z - O.stop.z) < 16 && Math.abs(v.sp) < 2.5) { O.st = 'load'; O.loadT = B.t; cmdSay('БТР на месте! Лётчики — в машину, остальным прикрывать!'); }
      if (O.st === 'load') {
        for (const u of ps) if (u.alive && !u.veh && !u.toVeh) vehBoardReq(u, v, 'pass');
        if (B.t - O.loadT > 9) for (const u of ps) if (u.down && !u.alive && !u.dead) { reviveUnit(u, 20, v.crew.drive); vehBoard(v, u, 'pass'); feed('Экипаж БТР занёс раненого лётчика', 'me'); }
        const inn = ps.filter((u) => u.veh === v).length, out = ps.filter((u) => !u.dead && (u.alive || u.down) && u.veh !== v).length;
        if (inn && (!out || B.t - O.loadT > 40) && B.t - O.loadT > 12) { O.st = 'leave'; cmdSay('Экипаж в машине! БТР уходит к переправе — прикройте его.'); }
      }
      if (O.wset && !O.wblown && (O.st === 'leave' || O.st === 'walk') && ![PL.pos].concat(units.filter((u) => u.team === 'h' && u.alive && !u.veh).map((u) => u.pos)).some((q) => Math.hypot(q.x - W0.x, q.z - W0.z) < 22) ) { O.wblown = true; if (O.wcm) O.wcm.visible = false; explode(O.wreck.pos.clone().setY(O.wreck.pos.y + 1), 3.4, { by: 'player', owner: PL, weap: 'charge' }); feed('Вертолёт подорван — противнику ничего не досталось', 'me'); }
      if (O.st === 'leave' && Math.hypot(v.pos.x - O.exit.x, v.pos.z - O.exit.z) < 18) { O.saved = ps.filter((u) => u.veh === v && u.alive).length; if (O.saved) { O.won = true; endBattle(true, 'Экипаж вывезен', true); return; } O.st = 'walk'; }
      if (O.st === 'walk') {
        if (PL.squad) for (const u of ps) if (u.alive && !u.veh && u.squad !== PL.squad) { const g = u.squad; if (g) g.members = g.members.filter((m) => m !== u); u.squad = PL.squad; PL.squad.members.push(u); u.slot = null; u.home = null; PL.squad.order = 'follow'; }
        if (!PL.alive && !ps.some((u) => u.alive)) { if (B.t - (O.lostT = O.lostT || B.t) > 40) { endBattle(false, 'Экипаж захвачен', true); return; } } else O.lostT = 0;
        const near = ps.filter((u) => u.alive && Math.hypot(u.pos.x - O.exit.x, u.pos.z - O.exit.z) < 22).length;
        if (near && near === ps.filter((u) => u.alive).length) { O.saved = near; O.won = true; endBattle(true, 'Экипаж выведен', true); return; }
      }
      B.obj2 = O.st === 'walk' || O.st === 'leave' ? { pos: O.exit, text: 'Переправа' } : { pos: O.W, text: 'Лётчики' };
    },
    hud(O) {
      const ps = O.pilots, s = ps.map((u) => (u.dead ? '<span style="color:#ff7a5c">✖</span>' : u.down && !u.alive ? '<span style="color:#ff7a5c">ранен</span>' : u.hp < 50 ? '<span style="color:#f2c94c">●</span>' : '<span style="color:#9fdc7a">●</span>')).join(' '), t = Math.max(0, O.btrT - B.t), p = B.obj2;
      return '◆ Лётчики: ' + s + '<br>' + (O.st === 'hold' ? 'БТР выйдет через <b>' + Math.floor(t / 60) + ':' + String(Math.ceil(t % 60) % 60).padStart(2, '0') + '</b>' : O.st === 'come' ? 'БТР в пути · ' + Math.round(O.btr.pos.distanceTo(O.W)) + ' м' : O.st === 'load' ? 'Посадка экипажа' : O.st === 'leave' ? 'Прикройте отход БТР' : 'Ведите лётчиков к переправе') + (p ? '<br>▶ ' + p.text + ' · ' + Math.round(p.pos.distanceTo(PL.pos)) + ' м' : '');
    },
    map(O, c, X, Y) { let x = X(O.W.x), y = Y(O.W.z); c.strokeStyle = '#ffd34d'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 5, y - 5); c.lineTo(x + 5, y + 5); c.moveTo(x + 5, y - 5); c.lineTo(x - 5, y + 5); c.stroke(); x = X(O.exit.x); y = Y(O.exit.z); c.strokeStyle = '#7ff0ff'; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.stroke(); },
    sum: (O) => 'Лётчиков спасено: ' + O.saved + ' из 2',
  },
  duel: {
    name: 'Снайперская дуэль', open: true, mute: true, unit: duelUnit, draw: duelDraw, brief: 'По нашему рубежу работают снайперы. Высмотреть лёжки и снять всех. После выстрела меняйте место: по пристрелянной позиции второй раз не промахнутся.',
    note: 'Вы, наблюдатель и трое бойцов в окопах. Блик прицела виден за пару секунд до выстрела, облачко пыли — сразу после. Кнопка «ПРИМАНКА»: боец поднимает каску, и снайпер может выдать себя.',
    bonusT: 'не больше четырёх выстрелов на снайпера', bonus: (O) => STATS.shots - B.startShots <= 4 * O.foes.length,
    roles: { svd: { n: 'СВД', w: ['svd', 'pya'], gren: 1, kits: 3 }, sv98: { n: 'СВ-98', w: ['sv98', 'pya'], gren: 1, kits: 3 }, vss: { n: 'ВСС «Винторез»', w: ['vss', 'svd', 'pya'], gren: 1, kits: 3 }, ksvk: { n: 'КСВК 12,7 мм', w: ['ksvk', 'pya'], gren: 1, kits: 3 } },
    setup() {
      const O = B.op; duelGeos(); B.wm = { name: 'Наш рубеж', h: [0, -1165], r: [0, -1500] }; O.yaw = 0; O.heat = 0; O.eshots = 0; O.baits = 0; O.baitT = 0; O.baitC = 0;
      const X = [-46, -22, 24, 47], cls = ['rifle', 'sniper', 'medic', 'rifle'], list = X.map((x, i) => { const s = opCell(x, -1170 + (i % 2) * 4, 0), u = makeUnit('h', cls[i], s.pos, 0); opPut(u, s); u.crouch = u.crouchT = 1; return u; });
      O.spot = list[1]; opSquad(list, 'Рубеж'); for (const x of [-10, 12, 36, -34]) opCell(x, -1173, 0);
      const me = opCell(1, -1172, 0, { len: 7 }); me.used = PL; O.me = me.pos; addCrate(3.5, -1168, 0.3, true);
      O.hides = duelHides(O, 8 + 2 * O.diff); const g = { id: 'sn', team: 'r', name: 'Снайперы', members: [], static: true, order: 'hold' };
      O.foes = []; for (let i = 0; i <= O.diff; i++) { const fr = O.hides.filter((h) => !h.used), h = fr[Math.floor(Math.random() * fr.length)]; if (!h) break; const u = makeUnit('r', 'sniper', h.pos, h.yaw); h.used = u; u.sn = { h, st: 'wait', t: 16 + i * 9 + rnd(0, 5), shots: 0 }; u.kits = 0; u.gren = 0; u.smokes = 0; u.vet = true; u.hp = 30; u.squad = g; g.members.push(u); O.foes.push(u); }
      O.side = [{ k: 'run', n: 'Снять снайпера на перебежке', s: 'на перебежке' }, { k: 'save', n: 'Сберечь всех на рубеже', s: 'без потерь', chk: (O) => O.mine.every((m) => m.alive) }];
      squads.push(g); O.baitM = opMesh(helmGeo, lamV, 0, 0, 0); O.baitM.visible = false;
      return new V3(me.pos.x, 0, me.pos.z + 0.3);
    },
    start(O) { feed('Снайперов: ' + O.foes.length + '. Осмотрите стога, кусты и развалины перед рубежом', 'me'); },
    shot(O, silent) { O.heat = Math.min(1, O.heat + (silent ? 0.16 : 0.42)); },
    act: (O) => (O.baits < 4 && B.t > O.baitC && Math.hypot(PL.pos.x - O.me.x, PL.pos.z - O.me.z) < 70 && O.mine.some((m) => m.alive && !m.down) ? { t: 'ПРИМАНКА ×' + (4 - O.baits), go: () => duelBait(O) } : null),
    tick(O, dt) {
      const st = P.stance, g = P.moving * (P.sprint ? 0.5 : [0.26, 0.1, 0.04][st]) + (P.vault ? 0.5 : 0) + [0.085, 0, 0][st];
      O.heat = clamp(O.heat + (O.vis ? g : -0.05) * dt - (g < 0.05 ? 0.055 : 0.02) * dt, 0, 1);
      if (O.baitM.visible) { O.baitM.position.y = O.baitY + Math.sin(B.t * 2.3) * 0.06; if (O.baitHit && B.t > O.baitHit) { O.baitHit = 0; O.baitM.visible = false; SS.sfx('metal', 0.5); feed('Каску сбило! Снайпер выдал себя', 'me'); } else if (!O.baitHit && !(O.baitT > B.t)) { O.baitM.visible = false; feed('Не клюнул', 'bad'); } }
      duelSay(O);
    },
    slow(O) {
      for (const u of O.foes) { if (u.alive) u.wasRun = u.state === 'move'; else if (u.wasRun) { u.wasRun = false; sideDone(O, 'run'); } } if (O.mine.some((m) => !m.alive)) sideGet(O, 'save').fail = true;
      O.vis = PL.alive && !B.veh && O.foes.some((u) => u.alive && u.state !== 'move' && duelSee(u, camera.position));
      if (O.foes.every((u) => !u.alive)) { O.won = true; endBattle(true, 'Снайперы уничтожены', true); return; }
      if (O.mine.length && !O.mine.some((m) => m.alive)) endBattle(false, 'Рубеж потерян', true);
    },
    hud: (O) => '◆ Снайперов осталось: <b>' + O.foes.filter((u) => u.alive).length + '</b> · наших: ' + O.mine.filter((m) => m.alive).length + ' из ' + O.mine.length + '<br>' + opBar(Math.min(5, Math.ceil(O.heat * 5))),
    map(O, c, X, Y) { if (O.rep && O.rep.t > B.t) { c.strokeStyle = '#ff7a5c'; c.lineWidth = 2; c.beginPath(); c.arc(X(O.rep.pos.x), Y(O.rep.pos.z), 8, 0, TAU); c.stroke(); } },
    sum: (O) => 'Снайперов снято: ' + O.foes.filter((u) => !u.alive).length + ' из ' + O.foes.length + '<br>Выстрелов противника: ' + O.eshots,
  },
  tongue: {
    name: 'Захват «языка»', stealth: true, wx: 'fog', brief: 'Туман. Между передовыми постами ходит офицер. Подойти к нему со спины, взять живым и довести до своих окопов на юге.',
    note: 'Вас четверо. Офицер обходит три поста, на повышенной сложности — с охраной. Кнопка «СХВАТИТЬ» срабатывает вплотную, со спины; если он обернулся — успейте схватить, пока не закричал. Если поднялась тревога, он побежит в тыл: раненый офицер сдастся, убитый — провал. Камень отвлекает часовых, нож снимает их без звука, в кустах вас почти не видно.',
    bonusT: 'офицер взят без тревоги', bonus: (O) => !!O.ghost,
    roles: { rifle: { n: 'Разведчик (Вал)', w: ['val', 'pya'], gren: 2, kits: 3 }, sniper: { n: 'Снайпер (ВСС)', w: ['vss', 'ak', 'pya'], gren: 1, kits: 3 }, mg: { n: 'Прикрытие (Вал, ПКМ)', w: ['val', 'pkm', 'pya'], gren: 1, kits: 2 } },
    setup() {
      const O = B.op, D = O.diff, y = faceYaw; opProps(); B.wm = { name: 'Нейтральная полоса', h: [-170, -1230], r: [-170, -1700] }; O.stones = 6;
      const sx = pickN([-250, -170, -90], 1)[0], cx = -170; O.yaw = 0;
      const list = ['lead', 'rifle', 'medic'].map((c, i) => { const u = makeUnit('h', c, opAt(sx - 6 + i * 5, -1262 + (i % 2) * 4), 0); u.wp = W_('vss'); u.mag = 20; u.vog = 0; u.gren = 1; u.vet = true; u.crouch = u.crouchT = 1; return u; }); opSquad(list, 'Разведгруппа').order = 'follow';
      // три поста в окопах, за ними палатка и стол с картой
      O.posts = [[-236, -1488, 0.2], [cx, -1508, 0], [-104, -1484, -0.2]];
      O.posts.forEach(([x, z, a], i) => { const g = opGrp('Пост № ' + (i + 1)); const s = opCell(x, z, a, { len: 5 }), u = makeUnit('r', i === 1 ? 'mg' : 'rifle', s.pos, a); opPut(u, s); u.squad = g; g.members.push(u); if (D || i === 1) opGuard('rifle', x + 5, z - 4, a + (i % 2 ? 2.4 : -0.7), g); });
      opMesh(opG.tent, lamV, cx + 4, -1552, 0.25); { const cv = wallCover(cx + 4, -1552, 0.25, 3.6, 4.2, 1.9, { gy: terrainH(cx + 4, -1552) }); BUILT.covers.push(cv); SG.dirty = true; BUILT.solids.push(SOLID[SOLID.length - 1]); }
      const T = opAt(cx - 3.5, -1548); opMesh(opG.table, lamV, T.x, T.z, 0.4); const mm = opMesh(opG.map, lamV, T.x, T.z, 0.4), C = opAt(cx + 22, -1540); opMesh(opG.cable, lamV, C.x, C.z, 0.6);
      { const g = opGrp('Охрана палатки'); opGuard('rifle', cx + 1, -1546, y(-0.3, 1), g); if (D > 1) opGuard('rifle', cx + 9, -1556, y(1, -0.4), g); }
      const pg = opPatrol('Офицер', pickN([[[-226, -1496], [-196, -1522], [-164, -1516], [-132, -1516], [-112, -1494], [-150, -1540], [-200, -1536]], [[-112, -1494], [-140, -1512], [-176, -1518], [-206, -1504], [-228, -1498], [-190, -1540], [-140, -1538]]], 1)[0], D ? 2 : 1);
      O.vip = pg.members[0]; O.vip.hp = O.hp0 = 220; O.vip.name = 'офицер'; O.vip.vip = true; O.vip.kits = 0; O.vip.gren = 0; O.vip.vog = 0; O.vip.smokes = 0; O.vip.speed = 1.2;
      opPatrol('Дозор', [[-262, -1440], [-170, -1446], [-80, -1438], [-120, -1462], [-220, -1462]], 2); if (D > 1) opPatrol('Дозор «Тыл»', [[-230, -1580], [-110, -1580], [-120, -1560], [-215, -1560]], 2);
      for (const u of units) if (u.team === 'r') { u.vog = 0; if (u.gren > 1) u.gren = 1; }
      for (const [x, z] of [[-215, -1400], [-150, -1390], [-120, -1425], [-190, -1428], [-250, -1420], [-95, -1405], [-170, -1470], [-205, -1470], [-138, -1468]]) opMesh(bushGeo, lamV, x + rnd(-6, 6), z + rnd(-4, 4), rnd(0, 6));
      for (let i = 0; i < 8; i++) opMesh(bushGeo, lamV, rnd(-265, -75), rnd(-1500, -1385), rnd(0, 6));
      O.ex = opAt(pickN([-60, -120, -260], 1)[0], -1188); opCell(O.ex.x, O.ex.z, 0, { len: 5 }); opCell(O.ex.x + 9, O.ex.z + 2, 0, { len: 4 });
      O.side = [{ k: 'map', n: 'Забрать карту со стола у палатки', s: 'карта', pos: T, t: 'КАРТА', dur: 2, say: 'Забираете карту', fn: () => { mm.visible = false; O.intel = true; feed('На карте отмечены посты и дозоры', 'me'); } }, { k: 'cable', n: 'Перерезать кабель связи', s: 'кабель', pos: C, t: 'КАБЕЛЬ', dur: 3, say: 'Режете кабель', fn: () => { O.noRf = true; feed('Связи с тылом нет: подкрепление не вызовут', 'me'); } }];
      return new V3(sx, 0, -1258);
    },
    start(O) { feed('Офицер ходит между постами. Его силуэт отметит бинокль', 'me'); feed('Кнопка «КАМЕНЬ» отвлекает часовых, «НОЖ» появится за спиной', 'me'); },
    alarm(O, why) { cmdSay('Тревога! ' + why + (O.cap ? '. Уводим пленного, бегом!' : '. Офицер уходит в тыл — не дайте ему уйти!')); O.reinf = B.t + (O.diff > 1 ? 30 : 45); if (!O.cap && O.vip.alive) { O.run = true; const v = O.vip; v.wspd = 0; v.speed = 4.1; sendTo(v, null, 0.8, opAt(-150, -1790), true); v.run = true; v.orderT = B.t + 200; } for (const u of units) if (u.team === 'r' && u.alive && !u.vip && u.pos.distanceTo(PL.pos) < 70) know(u, PL, 0.6); },
    act(O) {
      const v = O.vip, d = Math.hypot(v.pos.x - PL.pos.x, v.pos.z - PL.pos.z);
      if (!O.cap && v.alive && d < 3 && (v.surrendered || O.run || O.shouter === v || Math.abs(angDiff(faceYaw(PL.pos.x - v.pos.x, PL.pos.z - v.pos.z), v.yaw)) > 1.1)) return { t: 'СХВАТИТЬ', go: () => O.def.take(O) };
      if (O.cap && v.alive && d < 4 && O.quiet === false) return { t: O.stay ? 'ЗА МНОЙ' : 'ЛЕЖАТЬ', go: () => { O.stay = !O.stay; if (O.stay) { v.state = 'pos'; v.dest = null; } feed(O.stay ? 'Пленный лёг и ждёт' : 'Пленный идёт за вами', 'me'); } };
      return stealthAct(O) || sideAct(O) || hideAct(O);
    },
    take(O) {
      const v = O.vip; O.cap = true; O.run = false; v.cap = true; v.surrendered = true; v.patrol = null; v.inv = null; v.target = null; v.aw.clear(); v.gone.add('gun'); if (v.rig && v.rig.gun) v.rig.gun.visible = false; v.state = 'pos'; v.dest = null; v.speed = 4.6; v.orderT = 0; if (O.shouter === v) O.shouter = null;
      if (O.quiet) O.ghost = true; SS.sfx('rustle', 0.8); SHAKE.a += 0.03; cmdSay('«Язык» у нас! ' + (O.quiet ? 'Тихо уходим к своим окопам.' : 'Уходим, прикрываем!'));
    },
    unit(u, dt) { if (!u.cap) return false; u.target = null; u.vel.set(0, 0, 0); u.mv = lerp(u.mv, 0, dt * 6); u.prone = !!B.op.stay; u.crouchT = 1; u.head = lerp(u.head, 0, dt * 3); return true; },
    brain(O) {
      if (O.reinf && B.t > O.reinf) { O.reinf = 0; if (!O.noRf) { opReinf('Группа преследования', -160, -1700, ['lead', 'rifle', 'mg', 'rifle', 'rifle', 'medic', 'rifle', 'rifle'].slice(0, 4 + 2 * O.diff)); feed('С севера бежит группа преследования', 'bad'); } }
    },
    tick() {},
    slow(O) {
      const v = O.vip; if (!v.alive) { endBattle(false, 'Офицер убит', true); return; }
      if (!O.cap) {
        if (v.hp < O.hp0 * 0.62 && !v.surrendered) { v.surrendered = true; v.state = 'pos'; v.dest = null; v.patrol = null; v.orderT = 0; O.run = false; feed('Офицер ранен и поднял руки — берите его', 'me'); if (O.quiet) opAlarm('Офицер закричал'); }
        if (O.run && v.pos.z < -1740) { endBattle(false, 'Офицер ушёл в тыл', true); return; }
        if (O.run && v.state !== 'move') { sendTo(v, null, 0, opAt(-150, -1790), true); v.run = true; }
        B.obj2 = v.surrendered || O.run || (TK.h.has(v) && B.t - TK.h.get(v).t < 12) ? { pos: v.pos, text: v.surrendered ? 'Офицер сдаётся' : O.run ? 'Офицер убегает' : 'Офицер' } : { pos: opAt(-170, -1515), text: 'Посты противника' }; return;
      }
      v.aw.clear(); v.hp = Math.max(v.hp, 60);
      if (!O.stay && PL.alive) { const d = Math.hypot(v.pos.x - PL.pos.x, v.pos.z - PL.pos.z), bx = PL.pos.x + Math.sin(P.yaw) * 2.2, bz = PL.pos.z + Math.cos(P.yaw) * 2.2; v.run = d > 9 || P.sprint; v.speed = O.quiet && d < 12 ? 3.2 : 5.2; if (d > 3.4 && (v.state !== 'move' || !v.dest || Math.hypot(v.dest.x - bx, v.dest.z - bz) > 3)) sendTo(v, null, 0, new V3(bx, 0, bz), true); }
      B.obj2 = { pos: O.ex, text: 'Свои окопы' };
      if (PL.alive && !PL.downed && Math.hypot(PL.pos.x - O.ex.x, PL.pos.z - O.ex.z) < 16) { if (Math.hypot(v.pos.x - O.ex.x, v.pos.z - O.ex.z) < 24) { O.won = true; endBattle(true, '«Язык» доставлен', true); } else if (B.t > (O.wS || 0)) { O.wS = B.t + 12; feed('Пленный отстал — вернитесь за ним', 'bad'); } }
    },
    hud(O) { const v = O.vip, p = B.obj2; return '◆ ' + (O.cap ? '«Язык» с вами · ' + Math.round(v.pos.distanceTo(PL.pos)) + ' м' : v.surrendered ? 'Офицер сдаётся — подойдите' : O.run ? '<span style="color:#ff7a5c">Офицер уходит в тыл!</span>' : 'Возьмите офицера живым') + (p ? '<br>▶ ' + p.text + ' · ' + Math.round(p.pos.distanceTo(PL.pos)) + ' м' : ''); },
    map(O, c, X, Y) { for (const q of O.posts) mapDot(c, X(q[0]), Y(q[1]), '#ff8a4a'); mapRing(c, X(O.ex.x), Y(O.ex.z), '#7ff0ff'); if (O.cap || O.run) mapRing(c, X(O.vip.pos.x), Y(O.vip.pos.z), '#ffd34d', 5); },
    sum: (O) => 'Офицер: ' + (O.won ? 'доставлен' : O.vip.alive ? (O.cap ? 'взят, но не доставлен' : 'не взят') : 'убит') + '<br>Тревога: ' + (O.quiet ? 'не поднята' : O.why || 'поднята') + (O.knifed ? '<br>Снято ножом: ' + O.knifed : ''),
  },
  storm: {
    name: 'Штурм опорника', open: true, art: 3, acc: [2.1, 1.6, 1.25], brief: 'Взять три участка окопов противника: левый, правый и командный. Подавить пулемёты артиллерией, подойти под дымом, очистить траншеи гранатами. Потом отбить контратаку.',
    note: 'Девять человек против взвода в настоящих окопах. Наведите лазер бинокля и вызовите огонь или дым кнопкой «АРТ». Участок взят, когда в нём не осталось противника и есть кто-то из своих. После захвата продержитесь две-три минуты.',
    bonusT: 'опорник взят быстрее восьми минут', bonus: (O) => !!O.takenT && O.takenT < 480,
    roles: { rifle: { n: 'Штурмовик', w: ['ak', 'saiga', 'gp25', 'pya'], gren: 6, kits: 3 }, mg: { n: 'Пулемётчик', w: ['pkm', 'pya'], gren: 4, kits: 2 }, rpg: { n: 'Гранатомётчик', w: ['rpg', 'ak', 'pya'], gren: 4, kits: 2, rockets: 6 }, sniper: { n: 'Снайпер', w: ['svd', 'val', 'pya'], gren: 3, kits: 2 }, medic: { n: 'Санитар', w: ['ak', 'pya'], gren: 3, kits: 6 } },
    setup() {
      const O = B.op, D = O.diff; opProps(); const [X0, Z] = pickN([[50, -1590], [-120, -1472], [90, -1446]], 1)[0]; O.X0 = X0; O.Z0 = Z; B.wm = { name: 'Опорник', h: [X0, Z + 240], r: [X0, Z - 220] }; O.yaw = 0;
      // траншеи: изломанная передовая линия, ход сообщения и командный окоп
      const cells = [[-62, Z, 0.12, 9], [-50, Z - 3, -0.35, 6], [-32, Z - 2, 0.05, 8], [34, Z - 2, -0.05, 8], [50, Z - 3, 0.35, 6], [62, Z, -0.12, 9], [-7, Z - 34, 0.1, 9], [6, Z - 34, -0.1, 7]], sp = cells.map(([x, z, a, len]) => { const cv = pitCell(X0 + x, z, a, { len, wood: true }); cv.pts.h.forEach((s) => { s.pp = true; }); return cv.pts.h; });
      pitCell(X0 - 19, Z - 17, 1.0, { len: 7 }); pitCell(X0 + 20, Z - 17, -1.0, { len: 7 });
      O.sec = [{ n: 'Левый участок', s: 'Лев.', pos: opAt(X0 - 49, Z - 1), r: 24, sp: sp[0].concat(sp[1], sp[2]) }, { n: 'Правый участок', s: 'Прав.', pos: opAt(X0 + 49, Z - 1), r: 24, sp: sp[3].concat(sp[4], sp[5]) }, { n: 'Командный окоп', s: 'Ком.', pos: opAt(X0, Z - 34), r: 17, sp: sp[6].concat(sp[7]) }];
      const crew = [['mg', 'rifle', 'rifle', 'rpg', 'rifle', 'sniper', 'rifle'], ['rifle', 'mg', 'rifle', 'medic', 'rifle', 'rifle', 'rpg'], ['lead', 'rifle', 'medic', 'mg', 'rifle', 'rifle']];
      O.sec.forEach((s, i) => { const g = opGrp(s.n), n = [i < 2 ? 3 : 2, i < 2 ? 4 : 3, i < 2 ? 5 : 5][D], q = pickN(s.sp, s.sp.length); crew[i].slice(0, n).forEach((c, k) => { const p = q[k]; if (!p) return; const u = makeUnit('r', c, p.pos, p.yaw); opPut(u, p); u.squad = g; g.members.push(u); }); });
      for (const x of [-76, -24, 24, 76]) opMesh(opG.wire, lamV, X0 + x, Z + 26, 0);
      opMesh(opG.tent, lamV, X0 + 24, Z - 46, 0.4); const T = opAt(X0 - 1, Z - 41); opMesh(opG.table, lamV, T.x, T.z, 0.2); const mm = opMesh(opG.map, lamV, T.x, T.z, 0.2), M = opAt(X0 - 26, Z - 52), mo = [opMesh(mortarGeo, lamV, M.x - 1.5, M.z, Math.PI), opMesh(crateGeo, lamV, M.x + 1.4, M.z + 0.8, 0.3)];
      const own = [-26, -14, -3, 9, 21].map((x, i) => pitCell(X0 + x, Z + 240 + (i % 2) * 2, 0, { len: 9, wood: true }).pts.h), os = own[0].concat(own[1], own[3], own[4]);
      const at = []; for (let i = 0; i < 90 && at.length < 13; i++) { const x = X0 + rnd(-62, 62), z = Z + rnd(48, 215); if (at.some((q) => Math.hypot(q[0] - x, q[1] - z) < 21) || inForest({ x, z }) || solidAt(x, z, 2)) continue; at.push([x, z]); const k = at.length % 3, yaw = rnd(-0.3, 0.3); opMesh([trunkGeo, ruinGeo, hayGeo][k], lamV, x, z, yaw); const cv = wallCover(x, z, yaw, [4, 4.4, 2.8][k], [0.5, 0.4, 2.6][k], [0.5, 0.75, 2][k], { gy: terrainH(x, z) }); BUILT.covers.push(cv); BUILT.solids.push(SOLID[SOLID.length - 1]); } SG.dirty = true;
      const list = ['lead', 'mg', 'rpg', 'medic', 'rifle', 'rifle', 'sniper', 'rifle'].map((c, i) => { const s0 = os[(i * 2) % os.length], u = makeUnit('h', c, s0.pos, 0); opPut(u, s0); u.vet = i < 3; u.gren = 3; u.smokes = 2; return u; }); opSquad(list, 'Штурмовая группа').order = 'follow'; addCrate(X0 - 6, Z + 250, 0.3, true); addCrate(X0 + 8, Z + 252, -0.2, true);
      O.side = [{ k: 'map', n: 'Забрать карты из командного окопа', s: 'карты', pos: T, t: 'КАРТЫ', dur: 2, say: 'Забираете карты', fn: () => { mm.visible = false; O.intel = true; } }, { k: 'mort', n: 'Подорвать миномёт за опорником', s: 'миномёт', pos: M, t: 'ГРАНАТУ', dur: 3, say: 'Закладываете гранату', fn: () => { feed('Граната в стволе — отойдите! (6 с)', 'bad'); O.mb = B.t + 6; O.noMort = true; } }];
      O.mt = { M, mo, t: 45 }; O.st = 'take';
      return new V3(X0 - 3, 0, Z + 239.6);
    },
    start(O) { B.artLeft = O.def.art; updateArtBtn(); feed('Опорник в 240 м. Бинокль → замер лазером → «АРТ»: фугас по пулемётам или дым', 'me');
      const m = new V3(O.X0, 0, O.Z0); for (const s of O.sec) callArtillery(s.pos.clone(), 3, 9, 'h', 6 + Math.random() * 3, 1.5, false, 'art');
      for (const t0 of [13, 52]) for (let i = 0; i < 6; i++) B.shells.push({ t: t0 + i * 0.7, pos: new V3(m.x + (i - 2.5) * 29, 0, m.z + 34 + rnd(-5, 5)), team: 'h', wh: false, power: 0.3, smoke: true }); O.goT = 19; },
    tick(O) { if (O.mb && B.t > O.mb) { O.mb = 0; const M = O.mt.M; explode(M.clone().setY(M.y + 0.6), 2, { by: 'player', owner: PL, weap: 'charge' }); O.mt.mo.forEach((m) => { m.visible = false; }); } },
    act: (O) => stealthAct(O) || sideAct(O),
    slow(O) {
      if (O.goT && B.t > O.goT) { O.goT = 0; cmdSay('Батарея отработала, дым поставлен. Вперёд — перебежками, от укрытия к укрытию!'); }
      const foe = units.filter((u) => u.team === 'r' && u.alive), own = units.filter((u) => u.team === 'h' && u.alive && !u.down); let left = 0;
      // миномёт за опорником бьёт по наступающим, пока его не взяли
      if (!O.noMort && O.st === 'take' && B.t > O.mt.t) { O.mt.t = B.t + 38 - 6 * O.diff; const k = [...TK.r.entries()].filter(([e, q]) => B.t - q.t < 15); if (k.length) { const q = k[Math.floor(Math.random() * k.length)][1].pos; callArtillery(q.clone(), 2 + O.diff, 20 - 3 * O.diff, 'r', 5, 1.1, false, 'mortar'); if (!O.mSaid) { O.mSaid = true; feed('По нам работает миномёт из-за опорника!', 'bad'); } } }
      for (const s of O.sec) {
        if (s.done) continue; const e = foe.filter((u) => Math.hypot(u.pos.x - s.pos.x, u.pos.z - s.pos.z) < s.r).length, f = (PL.alive && Math.hypot(PL.pos.x - s.pos.x, PL.pos.z - s.pos.z) < s.r ? 1 : 0) + own.filter((u) => Math.hypot(u.pos.x - s.pos.x, u.pos.z - s.pos.z) < s.r).length; s.e = e;
        if (!e && f) { s.k = (s.k || 0) + 0.25; if (s.k > 2) { s.done = true; feed(s.n + ' взят!', 'me'); cmdSay(s.n + ' наш!'); if (!O.res) { O.res = true; const g = PL.squad; ['rifle', 'mg', 'rifle', 'medic'].forEach((c, i) => { const u = makeUnit('h', c, opAt(O.X0 - 8 + i * 5, O.Z0 + 205), 0); u.squad = g; u.smokes = 1; g.members.push(u); O.mine.push(u); }); O.n0 += 4; feed('Подходит резерв: четверо бойцов', 'me'); } } } else s.k = 0;
        if (!s.done) left++;
      }
      if (O.st === 'take' && !left) {
        O.st = 'hold'; O.takenT = B.t; O.holdT = B.t + 120 + 25 * O.diff; O.wv = 0; O.wT = B.t + 14; O.noMort = true; B.artLeft = Math.min(3, B.artLeft + 1); updateArtBtn(); PL.gren = Math.max(PL.gren, 3); updateGrenBtn(); addCrate(O.X0 + 4, O.Z0 - 29, 0.2, true); cmdSay('Опорник наш! Занять оборону — сейчас будут отбивать!');
        const fr = O.sec[2].sp.concat(O.sec[0].sp.slice(-3), O.sec[1].sp.slice(0, 3)); PL.squad.order = 'hold'; for (const m of PL.squad.members) if (m.alive && !m.down && fr.length) { const q = fr.splice(Math.floor(Math.random() * fr.length), 1)[0], s = { pos: q.pos.clone(), yaw: Math.PI + rnd(-0.4, 0.4), used: null, pp: true, pit: q.pit }; m.orderT = 0; sendTo(m, s, rnd(0, 0.8), null, true); m.run = true; m.home = s; }
      }
      if (O.st === 'hold') {
        if (O.wv < 2 + O.diff && B.t > O.wT) { const k = O.wv++, x = O.X0 + [0, -120, 120, 20][k]; O.wT = B.t + 36; opReinf('Контратака ' + (k + 1), x, O.Z0 - 230, ['lead', 'rifle', 'mg', 'rifle', 'rifle', 'rpg', 'medic', 'rifle'].slice(0, 5 + O.diff), ['front', 'flankL', 'flankR', 'front'][k]); feed('Противник контратакует с ' + ['севера', 'северо-запада', 'северо-востока', 'севера'][k] + '!', 'bad'); }
        if (B.t > O.holdT || (O.wv >= 2 + O.diff && !foe.length)) { O.won = true; endBattle(true, 'Опорник взят и удержан', true); return; }
        if (!own.length && !PL.alive) { endBattle(false, 'Опорник потерян', true); return; }
      }
      const n = O.sec.filter((s) => !s.done).sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0]; B.obj2 = n ? { pos: n.pos, text: n.n } : { pos: O.sec[2].pos, text: 'Держать опорник' };
    },
    hud(O) { const t = Math.max(0, O.holdT - B.t), p = B.obj2; return O.st === 'hold' ? '◆ Держаться ещё <b>' + Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') + '</b> · волн ' + O.wv + ' из ' + (2 + O.diff) : O.sec.map((s) => '<span style="color:' + (s.done ? '#9fdc7a' : 'inherit') + '">' + (s.done ? '✔' : '○') + ' ' + s.s + '</span>').join(' &nbsp;') + (p ? '<br>▶ ' + p.text + ' · ' + Math.round(p.pos.distanceTo(PL.pos)) + ' м' : ''); },
    map(O, c, X, Y) { for (const s of O.sec) mapDot(c, X(s.pos.x), Y(s.pos.z), s.done ? '#9fdc7a' : '#ff8a4a'); },
    sum: (O) => 'Участков взято: ' + O.sec.filter((s) => s.done).length + ' из 3' + (O.takenT ? '<br>Опорник взят за ' + Math.floor(O.takenT / 60) + ':' + String(Math.floor(O.takenT % 60)).padStart(2, '0') : ''),
  },
  spotter: {
    name: 'Глаза артиллерии', open: true, art: 9, spotR: 230, acc: [1.8, 1.4, 1.15], brief: 'Скрытно наблюдать за тылом противника с гребня. Найти пять целей в бинокль, замерить лазером и навести батарею. После огня менять окоп: рацию пеленгуют.',
    note: 'Вы, радист и прикрытие. Цели стоят в 350–650 м, среди стогов и кустов есть пустышки. Лазер бинокля → «АРТ» → пристрелка → фугас: по пристрелянному месту снаряды ложатся кучнее. Два вызова из одного окопа — и по нему ударят в ответ.',
    bonusT: 'уничтожены все пять целей', bonus: (O) => O.tg.every((t) => t.blown),
    roles: { sniper: { n: 'Корректировщик (СВ-98)', w: ['sv98', 'pya'], gren: 2, kits: 3 }, rifle: { n: 'Корректировщик (АК)', w: ['ak', 'pya'], gren: 3, kits: 3 }, mg: { n: 'Корректировщик (ПКМ)', w: ['pkm', 'pya'], gren: 2, kits: 2 } },
    setup() {
      const O = B.op, D = O.diff; opProps(); B.wm = { name: 'Гребень', h: [30, -1120], r: [0, -1760] }; O.yaw = 0; O.calls = []; O.found = 0;
      O.nest = [[-78, -1158], [22, -1172], [122, -1168]].map(([x, z]) => { opCell(x, z, 0, { len: 6 }); const s = opCell(x - 7, z + 3, 0.2), t = opCell(x + 7, z + 3, -0.2); return { pos: opAt(x, z), sp: [s, t] }; });
      const list = ['lead', 'mg', 'medic', 'rifle', 'sniper', 'mg'].map((c, i) => { const s = [O.nest[1].sp[0], O.nest[1].sp[1], O.nest[0].sp[1], O.nest[2].sp[0], O.nest[0].sp[0], O.nest[2].sp[1]][i], u = makeUnit('h', c, s.pos, 0); opPut(u, s); u.crouch = u.crouchT = 1; return u; }); opSquad(list, 'Наблюдательный пост'); addCrate(24, -1164, 0.2, true); addCrate(118, -1160, 0.2, true); addCrate(-74, -1150, 0.2, true);
      const K = [['Миномётная батарея', 'мин.', [[mortarGeo, -3], [mortarGeo, 3], [crateGeo, 0]]], ['Склад боеприпасов', 'склад', [[depotGeo, 0]]], ['Узел связи', 'связь', [[mastGeo, 0]]], ['Топливный пункт', 'топл.', [[opG.fuel, 0]]], ['Командный пункт', 'КП', [[opG.tent, 0], [opG.table, 4.5]]]], eye = O.nest.map((n) => new V3(n.pos.x, terrainG(n.pos.x, n.pos.z) + 0.7, n.pos.z)), p = new V3(); O.tg = [];
      const spot = (sep) => { for (let t = 0; t < 700; t++) { const x = rnd(-250, 190), z = rnd(-1770, -1500), y = terrainH(x, z); if (y < 0.4 || inForest({ x, z }) || O.tg.concat(O.fake || []).some((q) => Math.hypot(q.pos.x - x, q.pos.z - z) < sep)) continue; p.set(x, y + 1.3, z); if (eye.filter((e) => SS.obstHit(e, p) == null && staticHit(e, p) == null && los(e, p)).length < (t < 400 ? 2 : 1)) continue; return opAt(x, z); } return null; };
      K.forEach(([n, s, ms], i) => { const q = spot(85) || opAt(-200 + i * 90, -1580), t = { n, s, pos: q, hp: 100, mesh: ms.map(([g, dx]) => opMesh(g, lamV, q.x + dx, q.z, g === mortarGeo ? Math.PI : rnd(-0.4, 0.4))), kind: i === 1 ? 'depot' : i === 2 ? 'mast' : 'o' }; O.tg.push(t); const g = opGrp('Охрана: ' + n); for (let k = 0; k < 1 + (D > 0 ? 1 : 0); k++) opGuard(k ? 'mg' : 'rifle', q.x + 5 - k * 11, q.z + 4, Math.PI + rnd(-0.6, 0.6), g); });
      O.fake = []; for (let i = 0; i < 9; i++) { const q = spot(38); if (q) { O.fake.push({ pos: q }); opMesh([hayGeo, bushGeo, trunkGeo, ruinGeo][i % 4], lamV, q.x, q.z, rnd(0, 6)); } }
      O.rally = opAt(20, -985);
      O.side = [{ k: 'find', n: 'Обнаружить все пять целей до первого вызова огня', s: 'разведка до огня' }, { k: 'clean', n: 'Ни разу не попасть под ответный удар', s: 'без ответного удара', chk: (O) => !O.hitBack }];
      return new V3(22, 0, -1171.7);
    },
    start(O) { B.artLeft = O.def.art - O.diff; updateArtBtn(); SS.setAim && SS.setAim('hip'); feed('Осмотрите поле в бинокль. Задержите взгляд на цели — она попадёт на карту', 'me'); },
    act: (O) => sideAct(O),
    call(O) {
      const s = sideGet(O, 'find'); if (s && !s.done) s.fail = true; const n = O.calls.filter((c) => Math.hypot(c.x - PL.pos.x, c.z - PL.pos.z) < 40).length; O.calls.push(PL.pos.clone());
      if (n + 1 >= (O.diff > 1 ? 1 : 2) && !O.cb) { O.cb = { pos: PL.pos.clone(), t: B.t + 24 - 3 * O.diff }; cmdSay('Нас запеленговали! Менять окоп, быстро!'); }
    },
    boom(O, pt, pow, o) {
      if (!o || o.by !== 'player') return; for (const t of O.tg) { if (t.blown) continue; const d = Math.hypot(t.pos.x - pt.x, t.pos.z - pt.z), R = 7 + pow * 4; if (d > R) continue; t.hp -= (pow > 2 ? 150 : 70) * (1 - d / R); if (t.hp <= 0) { t.blown = true; t.bt = B.t + 0.35; } else feed(t.n + ': близкий разрыв, цель повреждена', 'me'); }
    },
    tick(O) { for (const t of O.tg) if (t.bt && B.t > t.bt) { t.bt = 0; opBlow(t); if (!t.seen) { t.seen = true; O.found++; } O.dead = O.tg.filter((q) => q.blown).length; cmdSay(t.n + ' — цель поражена! ' + O.dead + ' из 5.'); O.calls = []; } },
    slow(O) {
      // обнаружение: задержать оптику на цели
      const zoom = AIM.mode === 'bino' || (AIM.mode === 'scope' && (camera.fov || 70) < 30);
      if (PL.alive && zoom) { const d = new V3(0, 0, -1).applyQuaternion(camera.quaternion), q = new V3(); for (const t of O.tg) { if (t.seen) continue; q.set(t.pos.x, t.pos.y + 1.2, t.pos.z); const D = q.distanceTo(camera.position), a = q.clone().sub(camera.position).divideScalar(D).angleTo(d); if (a < 0.03 && staticHit(camera.position, q) == null && los(camera.position, q)) { t.look = (t.look || 0) + 0.25; if (t.look > 1.1) { t.seen = true; O.found++; feed('Обнаружена цель: ' + t.n + ' · ' + Math.round(D) + ' м · азимут ' + azOf(PL.pos, t.pos) + ' (' + O.found + ' из 5)', 'me'); SS.sfx('click', 0.5); if (O.found === 5) sideDone(O, 'find'); } } else t.look = 0; } }
      if (O.cb && B.t > O.cb.t) { const c = O.cb; O.cb = null; callArtillery(c.pos, 5 + 2 * O.diff, 8, 'r', 3, 1.5, false, 'mortar'); if (Math.hypot(PL.pos.x - c.pos.x, PL.pos.z - c.pos.z) < 24) { O.hitBack = true; const s = sideGet(O, 'clean'); if (s) s.fail = true; feed('Ответный удар по вашему окопу! На дно!', 'bad'); } else feed('Противник бьёт по пустому окопу', 'me'); }
      const n = O.dead || 0; if (n >= 1 && !O.w1) { O.w1 = true; O.wT = B.t + 18; } if (n >= 3 && !O.w2) { O.w2 = true; O.wT = B.t + 12; }
      if (O.wT && B.t > O.wT) { O.wT = 0; const k = O.wk = (O.wk || 0) + 1, x = k % 2 ? -190 : 200; opReinf('Поисковая группа ' + k, x, -1440, (O.diff ? ['lead', 'rifle', 'mg', 'rifle', 'rifle', 'medic'] : ['lead', 'rifle', 'rifle']).slice(0, 3 + O.diff), k % 2 ? 'flankL' : 'flankR'); feed('К гребню идёт поисковая группа с ' + (k % 2 ? 'северо-запада' : 'северо-востока'), 'bad'); }
      if (n >= 4) { if (!O.done) { O.done = true; cmdSay(n < 5 ? 'Четыре цели накрыты! Можно отходить к точке сбора или добить пятую.' : 'Все цели накрыты! Отход к точке сбора.'); } B.obj2 = { pos: O.rally, text: 'Точка сбора' }; if (PL.alive && !PL.downed && PL.pos.distanceTo(O.rally) < 14) { O.won = true; endBattle(true, 'Батарея отработала', true); } return; }
      if (B.artLeft <= 0 && !B.shells.some((s) => s.byPlayer) && !O.tg.some((t) => t.bt)) { if (!O.dryT) O.dryT = B.t + 4; else if (B.t > O.dryT) { endBattle(false, 'Снаряды кончились', true); return; } } else O.dryT = 0;
      if (O.cb) { const m = O.nest.filter((q) => q.pos.distanceTo(O.cb.pos) > 45).sort((a, b) => a.pos.distanceTo(PL.pos) - b.pos.distanceTo(PL.pos))[0]; B.obj2 = m ? { pos: m.pos, text: 'Запасной окоп' } : null; } else B.obj2 = null;
    },
    hud(O) { const c = O.cb; return O.tg.map((t) => '<span style="color:' + (t.blown ? '#9fdc7a' : t.seen ? '#f2c94c' : 'inherit') + '">' + (t.blown ? '✔ ' + t.s : t.seen ? '● ' + t.s : '○ ?') + '</span>').join(' &nbsp;') + '<br>' + (c ? '<span style="color:#ff7a5c">Пеленг! Удар через <b>' + Math.max(0, Math.ceil(c.t - B.t + 3)) + ' с</b></span>' : 'Заявок: <b>' + B.artLeft + '</b>') + (B.obj2 ? ' ▶ ' + B.obj2.text + ' ' + Math.round(B.obj2.pos.distanceTo(PL.pos)) + ' м' : ''); },
    map(O, c, X, Y) { for (const n of O.nest) mapRing(c, X(n.pos.x), Y(n.pos.z), '#7ff0ff', 4); for (const t of O.tg) if (t.seen) mapDot(c, X(t.pos.x), Y(t.pos.z), t.blown ? '#7d8a6f' : '#ff8a4a'); if (O.done) mapRing(c, X(O.rally.x), Y(O.rally.z), '#ffd34d'); },
    sum: (O) => 'Целей поражено: ' + O.tg.filter((t) => t.blown).length + ' из 5, обнаружено ' + O.found + '<br>Осталось заявок: ' + B.artLeft,
  },
};
HOOK.ops = OPS;
const SQN = ['1-е отделение', '2-е отделение', '3-е отделение', '4-е отделение', '5-е отделение', '6-е отделение', '7-е отделение'];
const RSQN = ['Штурмовая группа «Альфа»', 'Группа «Бета»', 'Группа «Гамма»', 'Группа «Дельта»', 'Группа «Эпсилон»', 'Группа «Дзета»'];
function addMortar(x, z, team) {
  const gy = terrainH(x, z);
  const mm = new THREE.Mesh(mortarGeo, lamV); mm.position.set(x, gy, z); mm.rotation.y = Math.PI; mm.castShadow = SHD; scene.add(mm);
  const m = { pos: new V3(x, gy, z), mesh: mm, crew: [], cool: rnd(20, 30), tgt: null, spread: 40, shots: 0, team, dyn: true };
  mortars.push(m); return m;
}
function startBattle() {
  if (!BATTLE_MAP) { S.gmode = 'battle'; S.autostart = true; try { localStorage.setItem('stepSniper', JSON.stringify(S)); } catch (e) { /* ignore */ } location.reload(); return; }
  clearBattle();
  const OPC = !S.mplay && S.campaign == null && S.ops && OPS[S.ops.id] ? S.ops : null;
  B.side = OPC ? 'h' : S.mplay && S.match ? (S.match.mode === 'adv' && S.match.side === 'r' ? 'r' : 'h') : S.side === 'r' ? 'r' : 'h';
  if (SS.setArmsSide) SS.setArmsSide(B.side);
  B.pvp = !!OPC || S.foe === 'man' || !SS.ROBOTS_ON;
  B.scen = OPC ? 'ops' : S.mplay && S.match ? 'match' : S.scen === 'att' ? 'att' : S.scen === 'wall' ? 'wall' : S.scen === 'points' ? 'points' : 'def';
  B.wm = B.scen === 'points' ? WMAPS.points : (WMAPS[S.map] || WMAPS.field);
  if (OPC) opInit(OPC);
  B.camp = window.CAMPAIGN && !OPC && B.scen !== 'match' ? window.CAMPAIGN.current() : null; B.campEv = B.camp ? B.camp.events.map((e) => Object.assign({ done: false }, e)) : OPC ? [] : autoVehEv();
  if (S.daynight && !OPC && !B.camp && (B.scen !== 'match' || (S.match && S.match.mode === 'adv')) && SS.dnStart) SS.dnStart();
  const nHt = clamp(Math.round(+S.nH || 18), 1, 100), nRt = clamp(Math.round(+S.nR || 6), 1, 100);
  const AT = attTeam(), DT = defTeam();
  Object.assign(B, { N: nRt, NA: AT === 'h' ? nHt : nRt, ND: DT === 'h' ? nHt : nRt, active: true, over: false, t: 0, rumbleT: 6, kills: 0, lost: 0, robotsKilled: 0, humansDown: 0, hitsE: 0, wave: 1, contactT: -99, rContactT: -99, lullSaid: false,
    startShots: STATS.shots, deadT: 0, dmgA: 0, dirs: [], brainT: 0, phaseD: 'hold', flareT: rnd(10, 20), hArtT: rnd(50, 70), mounted: null, mortarMode: null, spect: false, load: new Map(), loadR: new Map(),
    capOK: false, killedBy: '', taskMsg: '', kc: {}, kw: {}, healed: 0, trioKills: 0, announced: new Set(), obj2: null, pslot: null, sitT: rnd(40, 60), horizT: 3, cricketT: 1, fireT: 0, smokeSaid: 0, assaultSaid: false, alarm: B.scen !== 'def', reachedTrench: false, lastMortar: null, mmT: 0, objDone: false, diedShown: false, rf: 0, prepT: 0 });
  HOOK.battle = true; HOOK.over = false; HOOK.dead = false; HOOK.camRoll = 0; HOOK.camDY = 0; HOOK.speedMul = 1; HOOK.dispMul = 1; HOOK.chute = false;
  HOOK.playerTeam = B.side;
  fieldGroup.visible = true; SS.setRangeVisible(false);
  const R = roleOf();
  PL.team = B.side; PL.robot = B.side === 'r' && !B.pvp; PL.alive = true; PL.hp = 100; woundsReset(); PL.lastHit = -99; PL.kit = PL.robot ? 0 : (R.kits || 1); PL.gren = R.gren || 0; PL.calledMedic = false; PL.healer = null; PL.firedT = -99; PL.squad = null; PL.downed = false;
  B.artLeft = R.art || 3;
  P.robot = PL.robot;
  if (PL.robot) { PL.Z = {}; for (const z in PZ_DEF) PL.Z[z] = { armor: PZ_DEF[z][0], hp: PZ_DEF[z][1], max: PZ_DEF[z][1], int: 1 }; }
  let nH = nHt - (B.side === 'h' ? 1 : 0), nR = nRt - (B.side === 'r' ? 1 : 0);
  const fs = slots.front.slice().sort((a, b) => Math.abs(a.pos.x) - Math.abs(b.pos.x));
  const nearFree = (list, p) => list.filter((q) => !q.used).sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
  let pstart = null, ppos = null;
  if (B.scen === 'match') ppos = buildMatch();
  else if (B.op) ppos = B.op.def.setup();
  else if (B.scen === 'def') {
    // ===== люди обороняют: отдыхают в лагере, на постах — часовые, расчёты «Корда» и миномётов
    let ci = 0;
    const campPos = () => { const i = ci++; const a = i * 2.39996, r = 3.2 + Math.sqrt(i) * 2.3; const x = CAMPFIRE.x + Math.cos(a) * r * 1.4, z = CAMPFIRE.z + Math.sin(a) * r; return new V3(x, terrainH(x, z), z); };
    const placeH = (cls, s, camp) => {
      const p = camp ? campPos() : s.pos;
      const u = makeUnit('h', cls, p, camp ? faceYaw(CAMPFIRE.x - p.x, CAMPFIRE.z - p.z) : s.yaw);
      s.used = u; u.home = s;
      if (camp) u.state = 'camp'; else { u.spot = s; u.slot = s; }
      return u;
    };
    if (B.side === 'h') {
      let myM = null;
      if (S.role === 'mortar') { myM = mortars.find((m) => m.fixed); B.pslot = { pos: myM.pos.clone().add(_v.set(0, 0, 1.2)), text: 'Бегом к своему миномёту' }; myM.reserved = true; }
      const ps = S.role === 'sniper' ? slots.rear.slice().sort((a, b) => Math.abs(a.pos.x - 30) - Math.abs(b.pos.x - 30))[0] : fs[0];
      ps.used = PL;
      if (!B.pslot) B.pslot = { pos: ps.pos.clone(), text: S.role === 'sniper' ? 'Занять снайперскую позицию во второй траншее' : 'Занять позицию в первой траншее' };
      ppos = new V3(CAMPFIRE.x + 2.5, 0, CAMPFIRE.z + 3);
      if (nH >= 3) {
        const trio = { id: 'trio', team: 'h', name: 'Тройка', members: [], order: 'hold', player: true, orderT: 0 };
        ['rifle', 'mg', 'medic'].forEach((c) => { const s = nearFree(fs, ps.pos); const u = placeH(c, s, true); u.squad = trio; trio.members.push(u); nH--; });
        squads.push(trio); PL.squad = trio;
      }
    }
    const hq = { id: 'hq', team: 'h', name: 'Расчёты', members: [], static: true };
    const crewN = Math.min(2, Math.floor(nH / 6));
    for (let i = 0; i < crewN && nH >= 2; i++) { const n = nests[i]; n.wp = W_('kord'); for (let k = 0; k < 2; k++) { const u = makeUnit('h', 'hmg', n.pos, n.yaw); u.nest = n; n.crew.push(u); hq.members.push(u); nH--; } }
    const pits = mortars.filter((m) => m.fixed && !m.reserved);
    const morN = S.mortars === false ? 0 : Math.min(pits.length, Math.floor(nH / 7));
    for (let i = 0; i < morN && nH >= 1; i++) { const m = pits[i]; for (let k = 0; k < (nH >= 12 ? 2 : 1); k++) { const p = m.pos.clone().add(_v.set(k ? 1.1 : -1.1, 0, 0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('h', 'mortar', p, Math.PI); u.mortar = m; m.crew.push(u); hq.members.push(u); nH--; } }
    const snN = nH >= 14 ? 2 : nH >= 7 ? 1 : 0;
    for (let i = 0; i < snN && nH > 0; i++) { const s = i === 0 && POI.mill && !POI.mill.spots[0].used ? POI.mill.spots[0] : slots.rear.filter((q) => !q.used).sort((a, b) => Math.abs(a.pos.x - (i ? 45 : -45)) - Math.abs(b.pos.x - (i ? 45 : -45)))[0]; if (s) { const u = placeH('sniper', s, false); hq.members.push(u); nH--; } }
    if (hq.members.length) squads.push(hq);
    const roles = ['lead', 'mg', 'rpg', 'medic', 'rifle', 'rifle'];
    let k = 0;
    while (nH > 0) {
      const sq = { id: 'h' + k, team: 'h', name: SQN[k] || (k + 1) + '-е отделение', members: [], order: 'hold', turn: 0 };
      for (let i = 0; i < 6 && nH > 0; i++) { const s = fs.find((q) => !q.used) || slots.rear.find((q) => !q.used); if (!s) { nH = 0; break; } const u = placeH(roles[i], s, i > 0); u.squad = sq; sq.members.push(u); nH--; }
      if (sq.members.length) squads.push(sq);
      k++;
    }
    // ===== роботы наступают с дальних холмов
    const comps = [['assault', 'heavy', 'assault', 'rocket', 'assault'], ['assault', 'scout', 'assault', 'heavy'], ['assault', 'heavy', 'rocket', 'assault'], ['assault', 'assault', 'scout', 'heavy', 'rocket']];
    if (B.pvp) comps.splice(0, comps.length, ['lead', 'rifle', 'rifle', 'mg', 'medic', 'rifle'], ['rifle', 'rpg', 'rifle', 'sniper', 'rifle', 'mg'], ['rifle', 'mg', 'rifle', 'rifle', 'medic', 'rpg'], ['lead', 'rifle', 'sniper', 'rifle', 'mg', 'rifle']);
    const rmN = S.mortars !== false && !B.pvp && nR >= 8 ? Math.min(4, Math.floor(nR / 8)) : 0;
    const rmg = { id: 'rm', team: 'r', name: 'Миномётная батарея роботов', members: [], static: true };
    [[-180, -1480], [200, -1520], [-20, -1600], [420, -1450]].slice(0, rmN).forEach(([x, z]) => { const m = addMortar(x, z, 'r'); const u = makeUnit('r', 'mortar', m.pos.clone().add(_v.set(1, 0, 0.8)), 0); u.mortarU = m; m.crew.push(u); u.squad = rmg; rmg.members.push(u); nR--; });
    // у серых — свои миномёты в тылу, работают по целеуказаниям разведки
    if (B.pvp && S.mortars !== false && nR >= 12) { rmg.name = 'Миномёты серых'; [[-160, -1150], [180, -1180]].slice(0, Math.min(2, Math.floor(nR / 12))).forEach(([x, z]) => { const m = addMortar(x, z, 'r'); m.cool = rnd(20, 30); for (let k = 0; k < 2 && nR > 4; k++) { const p = m.pos.clone().add(_v.set(k ? 1.1 : -1.1, 0, -0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('r', 'mortar', p, Math.PI); u.mortar = m; m.crew.push(u); u.squad = rmg; rmg.members.push(u); nR--; } }); }
    if (rmg.members.length) squads.push(rmg);
    const tot = nR + (B.side === 'r' ? 1 : 0);
    const gN = Math.max(1, Math.round(tot / (B.pvp ? 6 : 4)));
    let made = 0;
    for (let gi = 0; gi < gN; gi++) {
      const n = gi === gN - 1 ? nR - made : Math.min(nR - made, Math.round(tot / gN));
      if (n <= 0) continue;
      const route = ROUTES[gi % ROUTES.length], sp = B.pvp ? 1 : 0;
      const wave = gi < Math.ceil(gN * 0.6) ? 1 : 2;
      const g = { id: 'r' + gi, team: 'r', name: RSQN[gi] || 'Группа ' + (gi + 1), members: [], phase: wave === 1 ? 'march' : 'wait', release: rnd(85, 110), route, wi: sp + 1, turn: 0, smoked: false };
      const comp = comps[gi % comps.length];
      for (let i = 0; i < n; i++) {
        const lane = Math.floor(gi / ROUTES.length) * 40;
        const x = route[sp][0] + (i - (n - 1) / 2) * 6 + lane, z = route[sp][1] - i * 4 - (wave === 2 ? 60 : 0) - lane;
        const u = makeUnit('r', comp[i % comp.length], new V3(x, terrainH(x, z), z), 0);
        u.squad = g; g.members.push(u); made++;
      }
      squads.push(g);
    }
    if (B.side === 'r') {
      const g = squads.find((q) => q.team === 'r' && !q.static);
      const r0 = g.route[B.pvp ? 1 : 0]; ppos = new V3(r0[0] - 8, 0, r0[1] + 6); PL.squad = g;
    }
  } else if (B.scen === 'wall' || B.scen === 'points') {
    // ===== стенка на стенку: две линии в поле, между ними река и укрытия
    const line = (team, n, z0) => {
      const man = team === 'h' || B.pvp;
      const comp = man ? ['lead', 'rifle', 'mg', 'rifle', 'rpg', 'medic', 'rifle', 'sniper'] : ['assault', 'heavy', 'assault', 'rocket', 'scout', 'assault'];
      const per = man ? 6 : 4, gN = Math.max(1, Math.ceil(n / per)); let k = 0;
      for (let gi = 0; gi < gN && n > 0; gi++) {
        const own = B.wm[team], en = B.wm[enemyTeam(team)], dx = (gi - (gN - 1) / 2) * Math.min(70, 640 / gN), x0 = own[0] + dx;
        const g = { id: team + 'w' + gi, team, name: (team === 'h' ? SQN : RSQN)[gi] || 'Группа ' + (gi + 1), members: [], phase: 'march', route: [[en[0] + dx, en[1]]], wi: 0, turn: 0, smoked: false, order: 'hold', holdLine: B.wm.hold === team };
        for (let i = 0; i < per && n > 0; i++) { const x = x0 + (i - per / 2) * 6, z = z0 + (i % 2) * (team === 'h' ? 5 : -5); const u = makeUnit(team, comp[(k++) % comp.length], new V3(x, terrainH(x, z), z), team === 'h' ? 0 : Math.PI); u.squad = g; g.members.push(u); n--; }
        squads.push(g);
      }
    };
    if (B.side === 'h') {
      ppos = new V3(B.wm.h[0], 0, B.wm.h[1] + 12);
      if (nH >= 3) { const trio = { id: 'trio', team: 'h', name: 'Тройка', members: [], order: 'follow', player: true, orderT: 0 }; ['rifle', 'mg', 'medic'].forEach((c, i) => { const x = B.wm.h[0] + (i - 1) * 4, z = B.wm.h[1] + 16; const u = makeUnit('h', c, new V3(x, terrainH(x, z), z), 0); u.squad = trio; trio.members.push(u); nH--; }); squads.push(trio); PL.squad = trio; }
    }
    line('h', nH, B.wm.h[1]); line('r', nR, B.wm.r[1]);
    if (B.side === 'r') { const g = squads.find((q) => q.team === 'r' && !q.static); ppos = new V3(B.wm.r[0] + 8, 0, B.wm.r[1] - 6); PL.squad = g; }
    if (S.mortars !== false) {
      if (nH >= 12) { const m = addMortar(B.wm.h[0] - 30, B.wm.h[1] + 90, 'h'); for (let j = 0; j < 2; j++) { const p = m.pos.clone().add(_v.set(j ? 1.1 : -1.1, 0, -0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('h', 'mortar', p, 0); u.mortar = m; m.crew.push(u); } }
      if (nR >= 8) { const m = addMortar(B.wm.r[0] + 30, B.wm.r[1] - 90, 'r'); const p = m.pos.clone().add(_v.set(1.1, 0, 0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('r', B.pvp ? 'mortar' : 'mortar', p, Math.PI); if (B.pvp) u.mortar = m; else u.mortarU = m; m.crew.push(u); }
    }
    { const a = B.wm.h, c = B.wm.r; addCrate(a[0] - 12, a[1] + 12, 0, true); addCrate(a[0] + 14, a[1] + 8, 0, true); addCrate(c[0] - 10, c[1] - 6, 0, true); addCrate(c[0] + 12, c[1] - 10, 0, true); }
  } else {
    // ===== люди штурмуют: роботы держат траншеи, люди десантируются в ~500 м
    const rcomp = B.pvp ? ['rifle', 'mg', 'rifle', 'rpg', 'sniper'] : ['assault', 'heavy', 'assault', 'rocket', 'scout'];
    const rmN = S.mortars !== false && !B.pvp && nR >= 6 ? Math.min(4, Math.floor(nR / 6)) : 0;
    const rmg = { id: 'rm', team: 'r', name: 'Миномёты роботов на высоте', members: [], static: true };
    mortars.filter((m) => m.fixed).slice(0, rmN).forEach((m) => { m.team = 'r'; m.cool = rnd(15, 25); const p = m.pos.clone().add(_v.set(1.1, 0, 0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('r', 'mortar', p, 0); u.mortarU = m; m.crew.push(u); u.squad = rmg; rmg.members.push(u); nR--; });
    if (rmg.members.length) squads.push(rmg);
    if (B.side === 'r') { const ps = fs[0]; ps.used = PL; ppos = ps.pos.clone(); }
    const spread = fs.filter((q, i) => i % 2 === 0).concat(fs.filter((q, i) => i % 2 === 1));
    let k = 0;
    while (nR > 0) {
      const g = { id: 'rd' + k, team: 'r', name: RSQN[k] || 'Группа ' + (k + 1), members: [], order: 'hold', turn: 0, phase: 'hold' };
      for (let i = 0; i < 5 && nR > 0; i++) {
        const s = spread.find((q) => !q.used) || slots.rear.find((q) => !q.used); if (!s) { nR = 0; break; }
        const u = makeUnit('r', rcomp[i % rcomp.length], s.pos, s.yaw); s.used = u; u.spot = s; u.slot = s; u.home = s; u.squad = g; g.members.push(u); nR--;
      }
      if (g.members.length) squads.push(g);
      if (B.side === 'r' && k === 0) PL.squad = g;
      k++;
    }
    // десант людей
    const hq = { id: 'hq', team: 'h', name: 'Миномётчики', members: [], static: true };
    const lmN = S.mortars === false ? 0 : nH >= 12 ? 2 : nH >= 6 ? 1 : 0;
    for (let i = 0; i < lmN; i++) { const m = addMortar(i ? 45 : -45, -640, 'h'); m.cool = rnd(10, 16); for (let j = 0; j < (nH >= 16 ? 2 : 1); j++) { const p = m.pos.clone().add(_v.set(j ? 1.1 : -1.1, 0, -0.6)); p.y = terrainH(p.x, p.z); const u = makeUnit('h', 'mortar', p, 0); u.mortar = m; m.crew.push(u); hq.members.push(u); nH--; } }
    B.prepT = 38;
    if (S.mortars !== false) for (let i = 0; i < 22; i++) callArtillery(new V3(rnd(-190, 190), 0, HILL.cz - rnd(140, 160)), 1, 6, 'h', 3 + i * 1.5, 1.8, false, 'art');
    for (let x = -360, i = 0; x <= 360; x += 20, i++) { const z = -240 + gauss() * 5; makeSmoke(new V3(x, terrainH(x, z), z), rnd(18, 21), rnd(210, 250), i % 2 ? 0 : 8, true); }
    if (S.role === 'mortar' && B.side === 'h') { const m = addMortar(0, -650, 'h'); m.reserved = true; B.pslot = { pos: m.pos.clone(), text: 'Ваш миномёт на ЛЗ' }; }
    if (hq.members.length) squads.push(hq);
    const air = (u, x, z, h) => { u.pos.set(x, terrainH(x, z) + h, z); addChute(u); u.state = 'pos'; };
    const roles = ['lead', 'mg', 'rpg', 'medic', 'rifle', 'sniper'];
    if (B.side === 'h') {
      ppos = new V3(0, 0, -545);
      if (nH >= 3) {
        const trio = { id: 'trio', team: 'h', name: 'Тройка', members: [], order: 'follow', player: true, orderT: 0 };
        ['rifle', 'mg', 'medic'].forEach((c, i) => { const u = makeUnit('h', c, new V3(), 0); air(u, (i - 1) * 9, -545 - 6 - i * 3, 72 + i * 4); u.squad = trio; trio.members.push(u); nH--; });
        squads.push(trio); PL.squad = trio;
      }
    }
    const tot = Math.max(1, Math.ceil(nH / 6));
    for (let k2 = 0; k2 < tot && nH > 0; k2++) {
      const route = HROUTES[k2 % HROUTES.length];
      const wave = k2 < 4 ? 1 : 2;
      const sq = { id: 'h' + k2, team: 'h', name: SQN[k2] || (k2 + 1) + '-е отделение', members: [], order: 'hold', turn: 0, phase: wave === 1 ? 'chute' : 'wait', release: rnd(70, 100), route, wi: 1, smoked: false };
      const off = Math.floor(k2 / HROUTES.length) * 30;
      for (let i = 0; i < 6 && nH > 0; i++) {
        const u = makeUnit('h', roles[i], new V3(), 0);
        const x = route[0][0] + (i - 2.5) * 7 + off, z = route[0][1] - (i % 2) * 6 - off;
        if (wave === 1) air(u, x, z, rnd(60, 95)); else { const zz = z - 150; u.pos.set(x, terrainH(x, zz), zz); }
        u.smokes = roles[i] === 'lead' ? 2 : roles[i] === 'rifle' ? 1 : 0;
        u.squad = sq; sq.members.push(u); nH--;
      }
      squads.push(sq);
    }
  }
  if (B.scen === 'att') { addCrate(-14, -548, 0.2, true); addCrate(16, -552, -0.2, true); }
  { const tl = ['front', 'flankL', 'support', 'flankR']; const ti = { h: 0, r: 0 };
    for (const g of squads) { if (g.static || g.player || g.advRole || !g.members.length) continue; if (WALL() || g.team === attTeam()) g.tactic = tl[ti[g.team]++ % 4]; }
    const defs = squads.filter((g) => !WALL() && g.team === defTeam() && !g.static && !g.player && g.members.length);
    if (defs.length >= 3) defs[defs.length - 1].reserve = true;
    defs.forEach((g, i) => { if (!g.reserve) g.sector = ['центр', 'левый фланг', 'правый фланг'][i % 3]; });
    const mine = squads.filter((g) => g.team === B.side && !g.static && !g.player && g.members.length).slice(0, 6);
    if (mine.length) B.taskMsg = mine.map((g) => g.name + ' — ' + (g.tactic ? TACT[g.tactic] : g.reserve ? 'резерв' : g.sector || 'оборона')).join('; ');
  }
  if (B.op) { B.recon = []; B.plan = {}; B.planT = {}; setupHeavy(); } else { setupRecon(); choosePlans(); setupHeavy(); }
  if (B.camp && S.campVet > 0) { let n = 0; for (const u of units) { if (n >= S.campVet) break; if (u.team === 'h' && !isBot(u)) { u.vet = true; n++; } } if (n) feed('В строю ' + n + ' ветеранов прошлых боёв: метче стреляют и быстрее реагируют', 'me'); }
  P.x = ppos.x; P.z = ppos.z; P.yaw = B.op ? B.op.yaw || 0 : B.side === attTeam() ? Math.PI : 0; P.pitch = 0.02;
  P.stance = 0; P.eye = PL.robot ? 2.15 : 1.62; P.jy = 0; P.vy = 0; P.vault = null; P.lean = 0;
  if (B.scen === 'att' && B.side === 'h') {
    P.jy = 70; HOOK.chute = true;
    B.pchute = new THREE.Mesh(chuteGeo, chuteMat); scene.add(B.pchute);
  }
  PL.pos.set(P.x, terrainH(P.x, P.z), P.z);
  if (!B.op) vehSetupBattle(PL.pos, P.yaw);
  B.autoEnter = !B.op && S.role === 'driver' && !PL.robot ? (VEH.find((v) => v.team === PL.team && v.kind === 'bmp') || VEH.find((v) => v.team === PL.team && v.kind === 'btr')) || null : null;
  // снаряжение по роли
  B.loadout = [];
  let ids = R.w.map(SS.arMain);
  const cur = RIFLES[S.rifle];
  if (!PL.robot && !B.op && cur && cur.org !== 'BOT' && !cur.mounted) {
    if (S.role === 'sniper' && cur.type === 'sniper') ids = [cur.id].concat(ids.filter((i) => i !== cur.id));
    if (S.role === 'rifle' && !S.ar && cur.type === 'auto' && cur.id !== 'pkm' && cur.id !== 'rpk') ids[0] = cur.id;
  }
  ids.forEach((id) => { const i = WIDX(id); if (i >= 0 && B.loadout.indexOf(i) < 0) B.loadout.push(i); });
  if (!B.loadout.length) B.loadout.push(WIDX(PL.robot ? 'rr' : 'ak'));
  RIFLES.forEach((r) => { TUR[r.id].mags = magDefault(r); TUR[r.id].ammo = r.mag; TUR[r.id].reserve = r.type === 'rocket' ? (r.atgm ? 3 : r.gl ? 8 : r.smoke ? 0 : r.org === 'BOT' ? 3 : (R.rockets != null ? R.rockets : 2)) : null; });
  SS.selectRifle(B.loadout[0]);
  ['bbar', 'hp', 'feed', 'minimap', 'obj'].forEach((id) => { const e = $(id); if (e) e.hidden = false; });
  document.body.classList.add('battle');
  B.captain = S.role === 'captain' && !PL.robot && !B.op; document.body.classList.toggle('captain', B.captain);
  $('bSquad').hidden = !(B.captain || (PL.squad && PL.squad.player)); $('bMed').hidden = PL.robot; $('bRepair').hidden = !!PL.robot; ['bDrone', 'bFpv', 'bAmmo', 'bDig'].forEach((id) => { $(id).hidden = !!PL.robot; }); $('bGren').hidden = !(PL.gren > 0);
  $('feed').innerHTML = ''; $('endScr').hidden = true;
  { const tn = (t) => (B.pvp ? (t === 'h' ? 'ЗЕЛЁНЫЕ' : 'СЕРЫЕ') : t === 'h' ? 'ЛЮДИ' : 'РОБОТЫ'); $('bHl').textContent = tn(B.side); $('bRl').textContent = tn(enemyTeam(B.side)); }
  updateArtBtn(); updateMedBtn(); updateGrenBtn();
  if (isNight() && SS.VIS.mode === 'off' && B.side === 'r' && !B.pvp) SS.setVision('thermal');
  else if (isDark() && SS.VIS.mode === 'off') SS.setVision('nvg');   // в кромешной тьме без прибора не видно даже своего оружия
  else if (!isNight() && SS.VIS.mode === 'nvg') SS.setVision('off');
  if (isNight() && !PL.robot) feed(SS.VIS.mode === 'nvg' ? 'ПНВ включён. Сменить на тепловизор или выключить — «ЕЩЁ» → «ПНВ»' : 'Ночь. Приборы ночного видения — «ЕЩЁ» → «ОПТИКА»', 'me');
  const roleName = (B.side === 'r' && !B.pvp ? { assault: 'штурмовик', heavy: 'тяжёлый пулемётчик', rocket: 'ракетчик', scout: 'разведчик' } : { captain: 'капитан взвода', rifle: 'стрелок', mg: 'пулемётчик', sniper: 'снайпер', rpg: 'гранатомётчик', medic: 'санитар', mortar: 'миномётчик', lead: 'командир тройки' })[S.role] || '';
  let intro;
  if (B.match || B.op) intro = null;
  else if (B.scen === 'points') intro = 'Война за точки А–Е. Захватывайте и держите точки (стойте рядом с флагом): у кого больше точек, тот сжигает билеты противника. Подкрепления приходят волнами.';
  else if (B.scen === 'wall') intro = 'Стенка на стенку: две линии в поле за рекой, между ними курганы и рощи. Вы — ' + roleName + '. Вперёд, держаться своих!';
  else if (B.scen === 'def') intro = B.side === 'h' ? 'Вы — ' + roleName + '. ' + (isNight() ? 'Ночь, отдых у костра. ' : 'Привал в лагере за высотой. ') + 'На постах часовые. По тревоге — бегом на позицию!' : 'Вы — ' + roleName + ' штурмовой группы. Цель — высота с траншеями, кв. ' + grid(new V3(0, 0, HILL.cz)) + '. Вперёд!';
  else intro = B.side === 'h' ? 'Вы — ' + roleName + '. Десант! Артподготовка и дымовая завеса, приземление в 500 м от высоты, кв. ' + grid(new V3(0, 0, -545)) + '.' : 'Вы — ' + roleName + '. Удерживаем высоту: ' + (B.pvp ? 'зелёные' : 'люди') + ' высаживают десант с севера.';
  if (intro) feed(intro, 'me');
  if (B.op) cmdSay(B.op.def.brief); else if (!B.match) cmdSay('Задача: ' + R.obj + '.');
  if (B.taskMsg && !B.match) setTimeout(() => { if (B.active) cmdSay('Взвод: ' + B.taskMsg + '.'); }, 3500);
  B.n0 = { h: aliveN('h'), r: aliveN('r') };
  B.drag = null; PL.revives = 0; B.dmgT = {}; B.wd = {}; B.wBase = null; B.seenT = {}; B.huntSaid = {}; B.tgt = { h: [], r: [] }; B.line = { h: 0, r: 0 }; B.lineBase = null; B.surT = 0; B.surAsk = 0; B.rallyT = 0; B.defWithdraw = false; B.evac = null; B.evacDone = false; B.vilT = 0; staffInit(); PL.aw = new Map(); B.digN = { h: 0, r: 0 }; B.fallback = false; B.fallTeam = null; B.fallPt = null; B.vilT = 0; B.mark = null; B.evacN = { h: 0, r: 0 }; B.kia = { h: 0, r: 0 }; B.pElev = 0; if (LZR) LZR.visible = false; setupPoints(); { const pe = $('pts'); if (pe) pe.hidden = !B.pts; }
  if (B.match) { if (B.match.mode === 'adv') advStart(); else matchLoadout(); }
  if (B.op) opStart();
  if (B.camp) feed('Кампания · миссия ' + (S.campaign + 1) + ': «' + B.camp.title + '»', 'me');
  SS.updateWeaponUI();
}
function stopBattle() {
  if (B.mortarMode) dismountMortar();
  clearBattle(); SS.setRumble(0);
  B.active = false; HOOK.battle = false; HOOK.dead = false; HOOK.camRoll = 0; HOOK.camDY = 0; HOOK.speedMul = 1; HOOK.dispMul = 1; HOOK.playerTeam = 'h'; HOOK.chute = false;
  P.robot = false; PL.robot = false;
  fieldGroup.visible = false;
  ['bbar', 'hp', 'feed', 'bArt', 'bSquad', 'bMed', 'bUse', 'sqPanel', 'minimap', 'obj', 'bGren'].forEach((id) => { const e = $(id); if (e) e.hidden = true; });
  document.body.classList.remove('battle');
  $('endScr').hidden = true; $('dmg').style.opacity = '0';
  RIFLES.forEach((r) => { TUR[r.id].reserve = null; TUR[r.id].mags = null; });
  $('wList').hidden = true; $('morePanel').hidden = true;
  if (RIFLES[S.rifle].org === 'BOT' || RIFLES[S.rifle].mounted) SS.selectRifle(0);
  P.x = 0; P.z = 0.6; P.yaw = 0; P.eye = 1.62; P.jy = 0; P.vault = null;
}
function endBattle(win, why, final) {
  if (B.over) return;
  if (final && win) { const mine = units.filter((u) => u.team === B.side); B.capOK = mine.filter((u) => u.alive).length > mine.length / 2; }
  if (final) { B.over = true; HOOK.over = true; if (VO()) VO().radio(win ? 'win' : 'lose', { force: true, cd: 5 }); }
  const shots = STATS.shots - B.startShots;
  const mm = Math.floor(B.t / 60), ss = Math.floor(B.t % 60);
  const hAll = units.filter((u) => u.team === 'h').length, rAll = units.filter((u) => u.team === 'r').length;
  const iAtt = B.side === attTeam();
  $('endE').textContent = final ? (win ? (WALL() ? 'Противник разбит' : iAtt ? (B.fallback ? 'Деревня взята' : 'Высота взята') : B.evac ? 'Атака выдохлась — отход прикрыт' : B.fallback ? 'Деревня удержана, атака отбита' : 'Высота удержана, атака отбита') : 'Бой проигран') : 'Вы выбыли из боя';
  $('endT').textContent = final ? (win ? 'Победа' : why) : why;
  const R = roleOf(), v = R.val();
  $('endP').innerHTML = 'Длительность: ' + mm + ' мин ' + ss + ' с<br>Роботов уничтожено: ' + B.robotsKilled + ' из ' + rAll + (B.side === 'r' ? ' (+ вы)' : '') + '<br>Людей выбыло: ' + B.humansDown + ' из ' + hAll + (B.side === 'h' ? ' (+ вы)' : '') +
    '<br>Лично вами: ' + B.kills + (B.healed ? ', перевязано: ' + B.healed : '') + '<br>Ваши выстрелы: ' + shots + ', попаданий: ' + B.hitsE + (shots ? ' (' + Math.round(B.hitsE / shots * 100) + '%)' : '') +
    '<br>Задача «' + R.obj + '»: ' + (v >= R.need ? '<b style="color:#9fdc7a">выполнена</b>' : v + ' из ' + R.need) + (final ? '' : '<br><br>Бой продолжается без вас.');
  if (B.pvp) { const ee = units.filter((u) => u.team === enemyTeam(B.side)), me2 = units.filter((u) => u.team === B.side); $('endP').innerHTML = 'Длительность: ' + mm + ' мин ' + ss + ' с<br>Противников выведено: ' + ee.filter((u) => !u.alive).length + ' из ' + ee.length + '<br>Ваши потери: ' + me2.filter((u) => !u.alive).length + ' из ' + me2.length + ' (+ вы)<br>Лично вами: ' + B.kills + (B.healed ? ', перевязано: ' + B.healed : '') + '<br>Ваши выстрелы: ' + shots + ', попаданий: ' + B.hitsE + (shots ? ' (' + Math.round(B.hitsE / shots * 100) + '%)' : '') + '<br>Задача «' + R.obj + '»: ' + (v >= R.need ? '<b style="color:#9fdc7a">выполнена</b>' : v + ' из ' + R.need) + (final ? '' : '<br><br>Бой продолжается без вас.'); }
  { const me = B.side, mine = units.filter((u) => u.team === me && !isBot(u)); if (mine.length) { const ok = mine.filter((u) => u.alive).length, ev = mine.filter((u) => u.evac).length, kia = mine.filter((u) => u.dead).length, wd = mine.filter((u) => u.down && !u.dead && !u.evac).length;
      const k = Math.round((ok + ev) / mine.length * 100); $('endP').innerHTML += '<br><br><b>Сохранено сил: ' + k + '%</b> — в строю ' + ok + ', эвакуировано раненых ' + ev + ', лежат раненые ' + wd + ', погибли ' + kia + '<br>' + (k >= 70 ? 'Отлично: людей сберегли.' : k >= 45 ? 'Потери ощутимые. Отходите раньше, тащите раненых в медпункт.' : 'Тяжёлые потери. Лучше уходить мелкими группами, чем терять взвод.'); } }
  $('endAgain').textContent = 'Ещё бой'; $('endAgain').hidden = !!(B.op && B.op.run);
  $('endWatch').hidden = !!final || !!B.op; $('endWatch').textContent = B.pts && !final ? 'Вернуться в бой (−5 билетов)' : 'Наблюдать бой';
  if ($('endNext')) $('endNext').hidden = true;
  if (B.op) opEnd(win, why, final);
  { const tk = $('endTake'); if (tk) tk.hidden = !!final || !!B.pts || PL.robot || !takeCandidate(); }
  if (!PL.alive && B.killedBy && !B.match) $('endP').insertAdjacentHTML('afterbegin', '<b>Вас достал: ' + B.killedBy + '</b><br>');   // не пересобирать: там могут быть кнопки
  if (final && B.camp && window.CAMPAIGN) { $('endP').innerHTML += '<br><br><b>' + (win ? 'Миссия «' + B.camp.title + '» выполнена!' : 'Миссия провалена — попробуйте ещё раз.') + '</b>'; window.CAMPAIGN.onEnd(win, { alive: units.filter((u) => u.team === 'h' && (u.alive || (u.down && !u.dead))).length + (PL.alive ? 1 : 0), n0: ((B.n0 && B.n0.h) || 1) + 1, pows: B.pows || 0, vLost: VEH.filter((v) => v.team === 'h' && !v.alive).length }); }
  setTimeout(() => { $('endScr').hidden = false; try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }, win ? 1500 : 400);
}
$('endAgain').addEventListener('click', () => { $('endScr').hidden = true; startBattle(); SS.setAim('hip'); });
$('endMenu').addEventListener('click', () => { $('endScr').hidden = true; SS.openMenu(); });
$('endWatch').addEventListener('click', () => {
  if (B.pts && !B.over) { $('endScr').hidden = true; const sp = B.wm[B.side]; B.tk[B.side] -= 5; PL.alive = true; PL.hp = 100; woundsReset(); PL.downed = false; HOOK.dead = false; HOOK.speedMul = 1; HOOK.camRoll = 0; HOOK.camDY = 0; B.spect = false; B.diedShown = false; B.deadT = 0; P.x = sp[0] + gauss() * 6; P.z = sp[1] + (B.side === 'h' ? 8 : -8); P.stance = 0; P.eye = PL.robot ? 2.15 : 1.62; P.yaw = B.side === 'h' ? 0 : Math.PI; if (PL.robot) { for (const z in PL.Z) { PL.Z[z].hp = PL.Z[z].max; PL.Z[z].int = 1; } } resupply(); SS.setAim('hip'); feed('Вы снова в бою (−5 билетов)', 'me'); return; }
  $('endScr').hidden = true; B.spect = true; HOOK.camRoll = 0; HOOK.camDY = 0;
  P.x = 0; P.z = HILL.cz - 60; P.eye = 3; P.yaw = 0; P.pitch = -0.05;
});

HOOK.startBattle = startBattle;
HOOK.stopBattle = stopBattle;
HOOK._dbg = { endBattle, opR, OPX, bushG: () => bushGeo, opHear, pitBad, FOREST, artFire, OPS, SOLID, opAct, opAlarm, opTick, opDrive, vehDamage, crates, know, share, setupHeavy, DRN, droneAdd, aiDroneLaunch, aiFpvLaunch, fpvHit, fpvBoom, narDir, heliAim, techMarks, vehMakeT: vehMake, vehPose: heliPose, vehRemove, aimRange, staticHit, rockets, launchGL, smokes, pickTarget, threat, staffHit, STAFF, campVehDest, teamMed, teamC, PT, VEH, VK, rockets, launchAtgm, MINES, mineAdd, sapperTick, minesTick, vehFaceFrom, vehBlocked, vehEnter, vehExit, vehSeat, vehSpawn, vehDrive, vehBlast, vehBullet, vehBoardReq, squads, motorTick, bagMesh, BUILT, advSpawnOpts, smokeAt: (x, z) => makeSmoke(new V3(x, terrainH(x, z), z), rnd(12, 15), 80), SOLID, ELEV, hurtPlayer, downHuman, retreatTo, orderTo, POI, CCP, elevY, takeOver, killDowned, playerDie, drops, crates, units, B, PL, explode, squads, covers, partDamage, hurtHuman, TK, smokes, nests, mortars, squadCmd, grenades, raiseAlarm, smokeBetween, visibleNow, los };
HOOK.nextWeapon = function () {
  if (!B.active) { SS.selectRifle(S.rifle + 1); return; }
  if (B.mounted || B.mortarMode) return;
  const i = (B.loadout.indexOf(S.rifle) + 1) % B.loadout.length;
  SS.selectRifle(B.loadout[i]);
};
HOOK.aimUI = function (m) { $('bArt').hidden = B.op && B.op.def.stealth ? !(B.active && m === 'hip') : B.op && !B.op.def.art ? true : B.match ? !(B.match.strikes > 0 && PL.alive && !B.over) : !(B.active && m === 'bino'); };
HOOK.lookScale = function () { return B.assistNear ? 0.6 : 1; };

const PROF = { ai: 0, upd: 0 }; HOOK.prof = PROF;
HOOK.update = function (dt, sdt) {
  updateRockets(sdt);
  updateDebris(sdt);
  updateSmokes(sdt);
  if (!B.active || B.freeze) { if (units.length) renderUnits(dt); return; }
  if (!$('menu').hidden) { renderUnits(0); return; }
  B.t += dt;
  if (PL.bleed > 0 && PL.alive && !PL.downed) {   // потеря крови
    PL.hp -= PL.bleed * 0.6 * dt; B.dmgA = Math.max(B.dmgA, 0.12 + 0.1 * Math.sin(B.t * 3));
    if (PL.W) { for (const k of WP) { const w = PL.W[k]; if (w.b > 0 && w.b < 0.35) w.b = Math.max(0, w.b - dt * 0.01); } woundSum(); }   // мелкие сами запекаются
    if (PL.hp <= 0) { PL.hp = 0; feed('Вы потеряли сознание от потери крови', 'bad'); playerDown(); }
    if ((B.blT = (B.blT || 0) - dt) <= 0) { B.blT = 1; bleedUI(); }
  }
  vehTick(sdt);
  const gy = plFly() ? B.veh.v.pos.y : terrainH(P.x, P.z);
  PL.vel.set((P.x - PL.pos.x) / Math.max(dt, 1e-3), plFly() ? B.veh.v.vy : 0, (P.z - PL.pos.z) / Math.max(dt, 1e-3));
  PL.pos.set(P.x, gy, P.z);
  PL.right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
  PL.crouch = P.stance > 0 ? 1 : 0;
  gridBuild(); plSep(sdt); stepsTick(sdt);
  if (!B.over) {
    B.brainT -= sdt;
    if (B.brainT <= 0) { B.brainT = 1.5; computeLoads(); if (B.op) opBrain(); else if (B.match) { if (B.match.phase === 'live') { brainAttack('h'); brainAttack('r'); if (B.match.mode === 'adv') { flareTick(); sapperTick(); } } } else { if (WALL()) { brainAttack('h'); brainAttack('r'); } else { brainAttack(attTeam()); brainDefend(defTeam()); } boundTick(); reconTick(); crewTick(); guardTick(); support(); commander(); if (B.pvp) sapperTick(); } if (!B.op) { staffTick('h'); staffTick('r'); } }
    // ИИ-LOD: дальние бойцы думают реже (накопленным шагом), ближние и экипажи — каждый кадр
    if (PL.alive && B.active && !PL.downed) playerPerceive(sdt);
    const _aiT0 = performance.now(); B.aif = (B.aif || 0) + 1;
    for (const u of units) {
      if (!u.alive) continue;
      let st = 1;
      if (!u.veh && !u.chute && !u.carry && sdt > 0) {
        const d = Math.abs(u.pos.x - PL.pos.x) + Math.abs(u.pos.z - PL.pos.z);
        if (d > 900) st = 3; else if (d > 420) st = 2;
      }
      if (st > 1) {
        u.lodAcc = (u.lodAcc || 0) + sdt;
        if ((u.id + B.aif) % st) continue;
        const ldt = Math.min(u.lodAcc, 0.12); u.lodAcc = 0;
        if (isBot(u)) updateRobot(u, ldt); else updateHuman(u, ldt);
        continue;
      }
      if (u.lodAcc) { const a = Math.min(u.lodAcc + sdt, 0.12); u.lodAcc = 0; if (isBot(u)) updateRobot(u, a); else updateHuman(u, a); continue; }
      if (isBot(u)) updateRobot(u, sdt); else updateHuman(u, sdt);
    }
    PROF.ai = PROF.ai * 0.9 + (performance.now() - _aiT0) * 0.1; PROF.n = units.reduce((a, u) => a + (u.alive ? 1 : 0), 0);
    updateShells(sdt);
    updateMortars(sdt);
    if (!B.op && (!B.pts || B.match)) aiDigTick();
    updateChutes(sdt);
    updateGrenades(sdt);
    minesTick(sdt);
    updateFires(sdt); pitSettle(sdt);
    updateDrag(sdt);
    woundsTick(sdt);
    if ((B.carT = (B.carT || 0) - sdt) <= 0) { B.carT = 1; carryTick(); finishTick(); }
    if (B.mark && B.t > B.mark.t) B.mark = null;
    if (B.pts && !B.match) pointsTick(sdt);
    if (B.campEv && B.campEv.length) campaignTick();
    atmosphere(dt);
    if (B.scen === 'def' && !B.alarm) { for (const u of units) if (u.team === 'r' && u.alive && !u.mortarU && Math.hypot(u.pos.x, u.pos.z - HILL.cz) < (B.pvp ? 900 : 1300)) { raiseAlarm((B.pvp ? 'Противник' : 'Роботы') + ' в квадрате ' + grid(u.pos) + ', ' + Math.round(Math.hypot(u.pos.x, u.pos.z - HILL.cz)) + ' м'); break; } }
    if (PL.alive && PL.team === attTeam() && Math.hypot(PL.pos.x, PL.pos.z - HILL.cz) < 158) B.reachedTrench = true;
    B.rumbleT -= dt;
    if (B.rumbleT <= 0) { B.rumbleT = 2; SS.setRumble(B.t - Math.max(B.contactT, B.rContactT || -99) < 20 ? 0.16 : 0.07); }
    if (PL.alive && PL.robot && B.t - PL.lastHit > 6) { for (const z in PL.Z) { const Z = PL.Z[z]; if (Z.hp > 0 && Z.hp < Z.max) Z.hp = Math.min(Z.max, Z.hp + dt * Z.max * 0.01); } PL.hp = PL.Z.torso.hp / PL.Z.torso.max * 100; }
    // итоги
    if (B.op) opArcs();
    if (B.match) matchTick(sdt); else if (B.op) opTick(sdt); else {
    const AT = attTeam(), DT = defTeam();
    const fighter = (u) => u.alive && !u.mortarU && !u.mortar && !(isBot(u) && u.crawl && (WALL() || Math.hypot(u.pos.x, u.pos.z - HILL.cz) > 250));
    const aAlive = units.some((u) => u.team === AT && fighter(u)) || (PL.alive && PL.team === AT);
    const dAlive = units.some((u) => u.team === DT && fighter(u)) || (PL.alive && PL.team === DT);
    const aIn = units.filter((u) => u.team === AT && u.alive && !u.crawl && Math.hypot(u.pos.x, u.pos.z - HILL.cz) < 160).length + (PL.alive && PL.team === AT && Math.hypot(PL.pos.x, PL.pos.z - HILL.cz) < 160 ? 1 : 0);
    const dHold = units.filter((u) => u.team === DT && fighter(u) && Math.hypot(u.pos.x, u.pos.z - HILL.cz) < 170).length + (PL.alive && PL.team === DT ? 1 : 0);
    if (B.pts) { if (B.tk.h <= 0) endBattle(B.side === 'r', 'Билеты закончились', true); else if (B.tk.r <= 0) endBattle(B.side === 'h', 'Билеты закончились', true); }
    else if (!aAlive) endBattle(B.side === DT, WALL() ? 'Ваша линия разбита' : 'Штурм отбит', true);
    else if (!dAlive) endBattle(B.side === AT, WALL() ? 'Ваша линия разбита' : 'Силы обороны уничтожены', true);
    else if (surrenderCheck(dt)) { /* конец по сдаче */ }
    else if (!WALL()) {
      const dN = units.filter((u) => u.team === DT && u.alive).length, d0 = units.filter((u) => u.team === DT).length || 1;
      if (!B.fallback) lineTick(DT, AT, dN, d0);
      // деревню держат, пока её не захлестнули; потом — организованный отход к транспорту на юге
      if (B.fallback && !B.defWithdraw && B.t - (B.fallT || 0) > 45) {
        const inV = (u) => Math.hypot(u.pos.x - VILL.x, u.pos.z - VILL.z) < 115;
        const aV = units.filter((u) => u.team === AT && u.alive && !u.down && inV(u)).length + (PL.alive && PL.team === AT && inV(PL) ? 1 : 0);
        const dV = units.filter((u) => u.team === DT && u.alive && !u.down && inV(u)).length + (PL.alive && PL.team === DT && inV(PL) ? 1 : 0);
        if (!B.vilT && dV >= Math.max(2, dN * 0.35)) B.vilT = B.t;   // гарнизон дошёл и занял деревню
        const held = B.vilT ? B.t - B.vilT > 40 : B.t - B.fallT > 200;
        if (((held && aV >= Math.max(3, dV * 1.5)) || dN <= Math.max(2, d0 * 0.15)) && B.t - ((B.dmgT && B.dmgT[DT]) || -99) < 30) evacStart(DT);
      }
      if (B.evac) evacTick(DT, AT);
    }
    }
  }
  if (PL.alive && PL.downed) {
    P.stance = 2; B.dmgA = Math.max(B.dmgA, 0.55 + 0.25 * Math.sin(B.t * 4));
    if (B.t - PL.downT > plBleed()) { feed('Вы истекли кровью', 'bad'); PL.hp = 0; playerDie(); }
  }
  if (!PL.alive && !B.spect) {
    B.deadT += dt;
    HOOK.camRoll = lerp(HOOK.camRoll || 0, 0.7, Math.min(1, dt * 2));
    HOOK.camDY = lerp(HOOK.camDY || 0, -(P.eye - 0.3), Math.min(1, dt * 2));
    if (B.deadT > 2.5 && !B.over && !B.match && $('endScr').hidden && !B.diedShown) { B.diedShown = true; endBattle(false, PL.robot ? 'Робот уничтожен' : 'Вы тяжело ранены', false); }
  }
  if (PL.alive) B.diedShown = false;
  updateFlare(dt);
  if (DRN.on || DRN.air.length || B.pvp) droneTick(dt);
  if (B.heavy && B.heavy.length) heavyTick(dt);
  if ((B.lgT = (B.lgT || 0) - dt) <= 0) { B.lgT = 1; stallTick(); powTick(); ammoTick(); if (VEH.length) aiRepairTick(); }
  for (let i = smokers.length - 1; i >= 0; i--) {
    const s = smokers[i]; s.t -= dt; s.acc += dt;
    if (s.t <= 0) { smokers.splice(i, 1); continue; }
    if (s.big && s.t > 12 && (s.facc = (s.facc || 0) + dt) > 0.1) { s.facc = 0; const fp = zonePoint(s.u, 'torso', new V3()); SS.fxGlow(fp.add(_v2.set(gauss() * 0.2, 0.3, gauss() * 0.2)), 0xff7a26, 0.45, 0.12, 0.5, _v3.set(gauss() * 0.2, 1.3, gauss() * 0.2), 0.9, 0, 0, 0); }
    if (s.acc > (s.big ? 0.22 : 0.45)) { s.acc = 0; const p = zonePoint(s.u, s.zone, new V3()); SS.spawnPuff(p, s.big ? 0x2b2926 : 0x4a4744, s.big ? 1.6 : 0.7, s.big ? 5 : 3, 1, s.big ? 1.6 : 0.9, 0.1); if (s.big && Math.random() < 0.2) sparks(p, 2, 0.25); }
  }
  fxL *= Math.exp(-dt * 13); fxLight.intensity = fxL;
  renderUnits(dt);
  if (S.assist && PL.alive && !PL.robot && !B.mounted && !B.mortarMode && AIM.mode !== 'bino' && B.active) {
    const cd = _v.set(0, 0, -1).applyQuaternion(camera.quaternion); let bw = null, ba = 0.075;
    for (const [e, k] of TK[PL.team]) {
      if (!e.alive || e.isPlayer || B.t - k.t > 1.5) continue;
      const tp = aimPointOf(e, 'torso', _v2), d = _v3.copy(tp).sub(camera.position), L = d.length(); if (L > 50 || L < 2) continue;
      d.divideScalar(L); const a = Math.acos(clamp(d.dot(cd), -1, 1)); if (a < ba) { ba = a; bw = [faceYaw(d.x, d.z), Math.asin(clamp(d.y, -1, 1))]; }
    }
    if (bw) { const k = Math.min(1, dt * 2.2); P.yaw += angDiff(bw[0], P.yaw) * k; P.pitch += (bw[1] - P.pitch) * k; }
  }
  // наводчик в технике: прицел мягко доводится к точке упреждения по замеченной цели рядом с перекрестием
  if (S.assist && PL.alive && B.veh && B.veh.seat === 'gun' && B.active) {
    const rf = SS.curRifle(), cd = _v.set(0, 0, -1).applyQuaternion(camera.quaternion); let bw = null, ba = 0.024;
    for (const [e, k] of TK[PL.team]) {
      if (!e.alive || e.isPlayer || B.t - k.t > 2) continue;
      const tp = aimPointOf(e, 'torso', _v2), L = tp.distanceTo(camera.position); if (L > 1400 || L < 8) continue;
      const tof = L / (rf.mv * 0.85); _v3.copy(tp).addScaledVector(e.vel || _a.set(0, 0, 0), tof);   // падение пули добавит автоприцел (HOOK.autoElev)
      const d = _v3.sub(camera.position).normalize(), a = Math.acos(clamp(d.dot(cd), -1, 1)); if (a < ba) { ba = a; bw = [faceYaw(d.x, d.z), Math.asin(clamp(d.y, -1, 1))]; }
    }
    if (bw) { const k = Math.min(1, dt * 2.6); P.yaw += angDiff(bw[0], P.yaw) * k; P.pitch += (bw[1] - P.pitch) * k; }
  }
  if (B.mounted) { const n = B.mounted; n.piv.rotation.y = P.yaw; n.piv.rotation.x = P.pitch; }
  // HUD
  B.dmgA = Math.max(0, B.dmgA - dt * 0.6);
  const low = PL.alive && PL.hp < 35 ? 0.25 + 0.15 * Math.sin(B.t * 6) : 0;
  $('dmg').style.opacity = Math.min(1, B.dmgA + low).toFixed(3);
  $('dmg').classList.toggle('bot', PL.robot);
  B.dirs = B.dirs.filter((d) => (d.t -= dt) > 0);
  B.hudT -= dt;
  if (B.hudT <= 0) {
    B.hudT = 0.25;
    $('bH').textContent = units.filter((u) => u.team === B.side && u.alive).length + (PL.alive ? 1 : 0);
    $('bR').textContent = units.filter((u) => u.team !== B.side && u.alive).length;
    $('hpFill').style.transform = 'scaleX(' + (Math.max(0, PL.hp) / 100).toFixed(3) + ')';
    $('hpFill').style.background = PL.hp < 35 ? '#ff7a5c' : PL.hp < 65 ? '#f2c94c' : '#9fdc7a';
    $('hpTxt').textContent = Math.max(0, Math.round(PL.hp));
    const nn = nearNest(), nm = nn ? null : nearMortar(), nw = nn || nm ? null : nearDowned(), nd = nn || nm || nw ? null : nearDrop(), ncr = !nn && !nm && !nd && !nw ? nearCrate() : null;
    { const e = $('bTow'); if (e) { const sh = !!(B.veh && B.veh.seat === 'drive' && (B.tow || towCand())); if (e.hidden === sh) e.hidden = !sh; const t = $('towTxt'); if (t && sh) t.textContent = B.tow ? 'СНЯТЬ' : 'ТРОС'; } }
    const nar = nearArmory(), npw = nearPOW(), oa = opAct();
    if (oa) { $('bUse').hidden = false; $('useTxt').textContent = oa.t; if (B.op) opHud(); updateArtBtn(); B.mmT -= 0.25; if (B.mmT <= 0) { B.mmT = 0.5; drawMinimap(); } return; }
    if (npw && !B.veh && !B.drag) { $('bUse').hidden = false; $('useTxt').textContent = 'В ПЛЕН'; updateArtBtn(); B.mmT -= 0.25; if (B.mmT <= 0) { B.mmT = 0.5; drawMinimap(); } return; }
    const nv = B.veh || nn || nm || nw || nd ? null : nearVeh();
    $('bUse').hidden = !(B.mounted || nn || B.mortarMode || nm || nd || ncr || nw || B.drag || nar || B.veh || nv);
    $('useTxt').textContent = B.veh ? 'ВЫЙТИ' : nv ? (nv.K.air ? 'В ВЕРТОЛЁТ' : nv.crew.drive ? 'В ' + nv.K.short : 'ЗА РУЛЬ') : nar && !B.drag ? 'ОРУЖЕЙКА' : B.drag ? 'БРОСИТЬ' : nw ? 'ТАЩИТЬ' : B.mounted ? 'СЛЕЗТЬ' : B.mortarMode ? 'ОТОЙТИ' : nn ? 'ЗА ПУЛЕМЁТ' : nm ? 'К МИНОМЁТУ' : nd ? 'ВЗЯТЬ ' + (B.loadout.indexOf(WIDX(nd.id)) >= 0 ? 'ПАТРОНЫ' : RIFLES[WIDX(nd.id)].name.split(' ')[0]) : 'ПАТРОНЫ';
    updateArtBtn();
    B.mmT -= 0.25; if (B.mmT <= 0) { B.mmT = mmBig ? 0.25 : 0.5; drawMinimap(); }
    if (B.pts && !B.match) { const pe = $('pts'); if (pe) { const me = B.side, foe = enemyTeam(me); pe.innerHTML = '<span class="tk me">' + Math.max(0, Math.round(B.tk[me])) + '</span>' + B.pts.map((p) => '<span class="pt ' + (p.own ? (p.own === me ? 'me' : 'foe') : 'n') + (p.contested ? ' c' : '') + '">' + p.n + '</span>').join('') + '<span class="tk foe">' + Math.max(0, Math.round(B.tk[foe])) + '</span>'; } }
    if (B.match) matchHud(); else if (B.op) opHud(); else {
    const R = roleOf(), v = R.val(), ob = $('obj');
    if (v >= R.need && !B.objDone) { B.objDone = true; cmdSay('Задача «' + R.obj + '» выполнена. Молодец!'); }
    if (ob) ob.innerHTML = (B.objDone ? '✔ ' : '◆ ') + R.obj + ' <b>' + Math.min(v, R.need) + '/' + R.need + '</b>' + (B.obj2 ? '<br>▶ ' + B.obj2.text + ' · ' + Math.round(B.obj2.pos.distanceTo(PL.pos)) + ' м' : '');
    }
  }
};
// помощник прицеливания и метки противника
const _sp = new V3();
function toScreen(p, W, H) { _sp.copy(p).project(camera); if (_sp.z > 1 || _sp.z < -1) return null; return [(_sp.x + 1) / 2 * W, (1 - _sp.y) / 2 * H]; }
HOOK.drawOverlay = function (o, W, H, D) {
  if (B.active && B.veh) vehGunIcon(o, W, H, D);
  if (!B.active) return;
  heliOverlay(o, W, H, D); droneOverlay(o, W, H, D);
  B.assistNear = false;
  const assist = S.assist || PL.robot;
  if (PL.alive) {
    const rf = SS.curRifle();
    let bestE = null, bd = 70 * D, bestS = null;
    // вражеские дроны в пределах 260 м: красный ромб и дальность — чтобы было по чему стрелять
    for (const d of DRN.air) {
      if (d.dead || d.team === PL.team || (DRN.on && DRN.on.d === d)) continue;
      const L = d.pos.distanceTo(camera.position); if (L > 260) continue;
      const sc = toScreen(d.pos, W, H); if (!sc || sc[0] < 0 || sc[0] > W || sc[1] < 0 || sc[1] > H) continue;
      const r = 6 * D; o.strokeStyle = 'rgba(255,90,60,.95)'; o.lineWidth = 1.5 * D; o.beginPath(); o.moveTo(sc[0], sc[1] - r); o.lineTo(sc[0] + r, sc[1]); o.lineTo(sc[0], sc[1] + r); o.lineTo(sc[0] - r, sc[1]); o.closePath(); o.stroke();
      o.fillStyle = 'rgba(255,120,90,.95)'; o.font = (9 * D) + 'px sans-serif'; o.textAlign = 'center'; o.fillText((d.kind === 'fpv' ? 'FPV ' : 'БПЛА ') + Math.round(L) + ' м', sc[0], sc[1] - r - 3 * D);
    }
    if (B.op && B.op.def.draw) B.op.def.draw(B.op, o, W, H, D);
    for (const [e, k] of TK[PL.team]) {
      if (!e.alive || B.t - k.t > 4 || e.isPlayer) continue;
      const head = aimPointOf(e, e.team === 'r' ? 'head' : 'head', new V3()); head.y += isBot(e) ? 0.45 : 0.3;
      const s = toScreen(head, W, H); if (!s || s[0] < 0 || s[0] > W || s[1] < 0 || s[1] > H) continue;
      const d = e.pos.distanceTo(PL.pos);
      o.fillStyle = PL.robot ? 'rgba(255,140,60,.9)' : 'rgba(255,70,50,.85)';
      o.beginPath(); o.moveTo(s[0], s[1] + 4 * D); o.lineTo(s[0] - 3.5 * D, s[1] - 1.5 * D); o.lineTo(s[0] + 3.5 * D, s[1] - 1.5 * D); o.closePath(); o.fill();
      const body = toScreen(aimPointOf(e, 'torso', new V3()), W, H);
      if (body) { const dc = Math.hypot(body[0] - W / 2, body[1] - H / 2); if (dc < bd) { bd = dc; bestE = e; bestS = body; } }
    }
    if (assist && (bestE && rf.type !== 'rocket' || bestE && HOOK.rocketElev)) {
      // точка, куда навести: с учётом падения пули и упреждения
      const tp = aimPointOf(bestE, 'torso', new V3());
      const Dm = tp.distanceTo(camera.position);
      const need = rf.type === 'rocket' ? HOOK.rocketElev(Dm) : SS.stdElev(rf, Dm) - (SS.elevRad ? SS.elevRad() : 0);
      const tof = Dm / ((rf.type === 'rocket' ? 230 : rf.mv) * 0.85);
      const ap = tp.clone().addScaledVector(bestE.vel || _v.set(0, 0, 0), tof); ap.y += need * Dm;
      const s = toScreen(ap, W, H);
      if (s) {
        o.strokeStyle = 'rgba(120,255,140,.95)'; o.lineWidth = 1.6 * D;
        o.beginPath(); o.moveTo(s[0], s[1] - 7 * D); o.lineTo(s[0] + 7 * D, s[1]); o.lineTo(s[0], s[1] + 7 * D); o.lineTo(s[0] - 7 * D, s[1]); o.closePath(); o.stroke();
        o.beginPath(); o.moveTo(bestS[0], bestS[1]); o.lineTo(s[0], s[1]); o.setLineDash([3 * D, 3 * D]); o.stroke(); o.setLineDash([]);
        if (Math.hypot(s[0] - W / 2, s[1] - H / 2) < 24 * D) B.assistNear = true;
        o.fillStyle = 'rgba(120,255,140,.9)'; o.font = 10 * D + 'px monospace'; o.textAlign = 'center'; o.fillText(Math.round(Dm) + ' м', s[0], s[1] - 11 * D);
      }
    }
  }
  if (PL.robot && PL.alive) {
    o.fillStyle = 'rgba(255,90,30,0.035)'; o.fillRect(0, 0, W, H);
    if (PL.Z.head.hp <= 0 || (PL.Z.head.hp < PL.Z.head.max * 0.3 && Math.random() < 0.3)) { o.fillStyle = 'rgba(200,200,200,' + (0.08 + Math.random() * 0.1) + ')'; for (let i = 0; i < 40; i++) o.fillRect(Math.random() * W, Math.random() * H, 30 * D, 2 * D); }
    const x0 = ((MM && !MM.hidden ? MM.getBoundingClientRect().right : 0) + 10) * D, y0 = 14 * D, s = 6 * D;
    const col = (z) => { const Z = PL.Z[z]; const f = Math.max(0, Z.hp / Z.max); return Z.hp <= 0 ? 'rgba(60,60,60,.8)' : 'rgba(' + Math.round(255 - 150 * f) + ',' + Math.round(80 + 140 * f) + ',60,.85)'; };
    o.fillStyle = col('head'); o.fillRect(x0 + s * 1.5, y0, s * 1.6, s * 1.4);
    o.fillStyle = col('torso'); o.fillRect(x0 + s, y0 + s * 1.6, s * 2.6, s * 3);
    o.fillStyle = col('armL'); o.fillRect(x0, y0 + s * 1.6, s * 0.8, s * 3);
    o.fillStyle = col('armR'); o.fillRect(x0 + s * 3.8, y0 + s * 1.6, s * 0.8, s * 3);
    o.fillStyle = col('legs'); o.fillRect(x0 + s, y0 + s * 4.8, s * 1.1, s * 3); o.fillRect(x0 + s * 2.5, y0 + s * 4.8, s * 1.1, s * 3);
  }
  // тройка: метки своих бойцов
  if (PL.squad && PL.alive && !PL.robot) {
    for (const m of PL.squad.members) {
      if (!m.alive) continue;
      const s = toScreen(_v.set(m.pos.x, m.pos.y + 2.1, m.pos.z), W, H); if (!s) continue;
      o.fillStyle = 'rgba(120,200,255,.6)'; o.beginPath(); o.moveTo(s[0], s[1] + 3 * D); o.lineTo(s[0] - 3 * D, s[1] - 2 * D); o.lineTo(s[0] + 3 * D, s[1] - 2 * D); o.closePath(); o.fill();
    }
  }
  // свои: маленькие голубые метки (видно, где свои, даже без помощника)
  if (PL.alive) {
    o.fillStyle = 'rgba(110,185,255,.65)';
    for (const u of units) {
      if (!u.alive || u.team !== PL.team || (PL.squad && u.squad === PL.squad)) continue;
      const dd = Math.abs(u.pos.x - PL.pos.x) + Math.abs(u.pos.z - PL.pos.z); if (dd < 6 || dd > 700) continue;
      const s = toScreen(_v.set(u.pos.x, u.pos.y + (isBot(u) ? 2.6 : 2.05), u.pos.z), W, H); if (!s) continue;
      o.beginPath(); o.moveTo(s[0], s[1] + 3 * D); o.lineTo(s[0] - 2.6 * D, s[1] - 1.2 * D); o.lineTo(s[0] + 2.6 * D, s[1] - 1.2 * D); o.closePath(); o.fill();
    }
  }
  // точки на экране
  if (B.pts && PL.alive) for (const p of B.pts) {
    const s = toScreen(_v.set(p.pos.x, p.pos.y + 7.5, p.pos.z), W, H); if (!s) continue;
    const col = p.own ? (p.own === B.side ? 'rgba(90,162,255,.9)' : 'rgba(255,90,70,.9)') : 'rgba(210,210,210,.85)';
    o.strokeStyle = col; o.lineWidth = 2 * D; o.beginPath(); o.arc(s[0], s[1], 9 * D, 0, TAU); o.stroke();
    o.fillStyle = col; o.font = '700 ' + 11 * D + 'px sans-serif'; o.textAlign = 'center'; o.fillText(p.n, s[0], s[1] + 4 * D);
    const dd = Math.round(p.pos.distanceTo(PL.pos)); if (dd > 30) { o.font = 9 * D + 'px monospace'; o.fillText(dd + ' м', s[0], s[1] + 20 * D); }
    if (ADVM()) {
      const F = B.match.F, me = B.side, k = Math.abs(p.cap) / 100;
      if (k > 0.01 && k < 0.999) { o.strokeStyle = (p.cap > 0) === (me === 'h') ? 'rgba(90,162,255,.95)' : 'rgba(255,90,70,.95)'; o.lineWidth = 3 * D; o.beginPath(); o.arc(s[0], s[1], 13 * D, -Math.PI / 2, -Math.PI / 2 + TAU * k); o.stroke(); }
      const lab = p.i === F.att[me] ? 'АТАКА' : p.i === F.def[me] ? 'ОБОРОНА' : '';
      if (lab) { o.font = '700 ' + 9 * D + 'px sans-serif'; o.fillStyle = lab === 'АТАКА' ? 'rgba(242,201,76,.95)' : 'rgba(150,200,255,.95)'; o.fillText(lab + (p.contested ? ' · БОЙ' : ''), s[0], s[1] - 15 * D); }
    }
  }
  // ИК-маячки своих: мигают в ПНВ и тепловизоре (свои — по вашей стороне)
  if (SS.VIS && SS.VIS.mode !== 'off' && PL.alive) {
    const col = SS.VIS.mode === 'nvg' ? 'rgba(215,255,205,' : 'rgba(255,255,255,';
    for (const u of units) {
      if (u.team !== PL.team || (!u.alive && !u.down) || u.dead || u.evac) continue;
      const d = Math.abs(u.pos.x - camera.position.x) + Math.abs(u.pos.z - camera.position.z); if (d > 900) continue;
      const s = toScreen(_v.set(u.pos.x, u.pos.y + (u.alive ? (u.prone ? 0.5 : 1.95 - u.crouch * 0.5) : 0.4), u.pos.z), W, H); if (!s) continue;
      if ((B.t * 1.6 + (u.id % 5) * 0.17) % 1 >= 0.22) { o.fillStyle = col + '.3)'; o.fillRect(s[0] - 1 * D, s[1] - 1 * D, 2 * D, 2 * D); continue; }   // вспышка раз в ~0,6 с, вразнобой
      const r = (d < 150 ? 4 : 3) * D; o.fillStyle = col + '.97)'; o.beginPath(); o.arc(s[0], s[1], r, 0, TAU); o.fill(); o.fillStyle = col + '.3)'; o.beginPath(); o.arc(s[0], s[1], r * 3, 0, TAU); o.fill();
    }
  }
  // медпункты (когда тащите раненого) и точка указки
  if (PL.alive && (B.drag || (B.mark && B.mark.pos))) {
    const list = B.drag ? (!WALL() && PL.team === defTeam() ? CCP : [ccpFor(PL.team, PL.pos)]) : [];
    for (const cc of list) { const s = toScreen(_v.set(cc.pos.x, cc.pos.y + 3, cc.pos.z), W, H); if (!s) continue; o.fillStyle = 'rgba(255,255,255,.9)'; o.fillRect(s[0] - 9 * D, s[1] - 9 * D, 18 * D, 18 * D); o.fillStyle = '#d22'; o.fillRect(s[0] - 7 * D, s[1] - 2 * D, 14 * D, 4 * D); o.fillRect(s[0] - 2 * D, s[1] - 7 * D, 4 * D, 14 * D); o.fillStyle = '#fff'; o.font = '600 ' + 10 * D + 'px sans-serif'; o.textAlign = 'center'; o.fillText(Math.round(cc.pos.distanceTo(PL.pos)) + ' м', s[0], s[1] + 22 * D); }
    if (B.mark) { const s = toScreen(_v.set(B.mark.pos.x, B.mark.pos.y + 1.5, B.mark.pos.z), W, H); if (s) { o.strokeStyle = 'rgba(93,255,122,.95)'; o.lineWidth = 2 * D; o.beginPath(); o.arc(s[0], s[1], 8 * D, 0, TAU); o.moveTo(s[0], s[1] + 8 * D); o.lineTo(s[0], s[1] + 16 * D); o.stroke(); o.fillStyle = 'rgba(93,255,122,.95)'; o.font = '600 ' + 10 * D + 'px sans-serif'; o.textAlign = 'center'; o.fillText(B.mark.name, s[0], s[1] - 12 * D); } }
  }
  // тяжёлое ранение: отсчёт
  if (PL.downed) { const left = Math.max(0, plBleed() - (B.t - PL.downT)); o.fillStyle = 'rgba(255,80,60,.95)'; o.font = '700 ' + 16 * D + 'px monospace'; o.textAlign = 'center'; o.fillText('ТЯЖЁЛОЕ РАНЕНИЕ · ' + left.toFixed(0) + ' с · санитар!', W / 2, H * 0.42); const rl = 2 - (PL.revives || 0); o.font = '600 ' + 11 * D + 'px sans-serif'; o.fillText(rl > 1 ? 'Поднять вас могут ещё 2 раза' : 'Последний раз: следующее тяжёлое ранение — эвакуация', W / 2, H * 0.42 + 18 * D); }
  // метки раненых своих
  if (PL.alive && !PL.robot) {
    for (const u of units) {
      if (u.team !== PL.team || u.nest || u.stab) continue;
      const mine = PL.squad && u.squad === PL.squad;
      const hurt = u.alive && u.hp < 55, dn = !u.alive && u.down;
      if (!hurt && !dn) continue;
      const dd = Math.abs(u.pos.x - PL.pos.x) + Math.abs(u.pos.z - PL.pos.z); if (dd > (mine ? 400 : 90)) continue;
      const s = toScreen(_v.set(u.pos.x, u.pos.y + (dn ? 0.6 : 2.0), u.pos.z), W, H); if (!s) continue;
      o.fillStyle = dn ? 'rgba(255,80,60,.85)' : 'rgba(242,201,76,.85)';
      o.beginPath(); o.arc(s[0], s[1], 2.6 * D, 0, TAU); o.fill();
    }
  }
  // точка задачи
  if (B.obj2 && PL.alive) {
    const s = toScreen(_v.set(B.obj2.pos.x, B.obj2.pos.y + 2.5, B.obj2.pos.z), W, H);
    if (s) { const k = 8 * D; o.strokeStyle = '#f2c94c'; o.lineWidth = 2 * D; o.beginPath(); o.moveTo(s[0], s[1] - k); o.lineTo(s[0] + k, s[1]); o.lineTo(s[0], s[1] + k); o.lineTo(s[0] - k, s[1]); o.closePath(); o.stroke(); o.fillStyle = '#f2c94c'; o.font = 600 + ' ' + 11 * D + 'px monospace'; o.textAlign = 'center'; o.fillText(Math.round(B.obj2.pos.distanceTo(PL.pos)) + ' м', s[0], s[1] + k + 12 * D); }
  }
  // миномёт игрока
  if (B.mortarMode) {
    const m = B.mortarMode, az = Math.round(((-P.yaw * 180 / Math.PI) % 360 + 360) % 360);
    o.fillStyle = 'rgba(0,0,0,.45)'; o.fillRect(W / 2 - 170 * D, 58 * D, 340 * D, 24 * D);
    o.fillStyle = '#f2e6b0'; o.font = 600 + ' ' + 12 * D + 'px monospace'; o.textAlign = 'center';
    o.fillText('82 мм · мин ' + (m.ammo == null ? MORT_AMMO : m.ammo) + ' · дальность ' + m.range + ' м · азимут ' + az + '° · подлёт ' + Math.round(7 + m.range / 260) + ' с', W / 2, 75 * D);
    const tp = m.pos.clone().add(_v.set(-Math.sin(P.yaw) * m.range, 0, -Math.cos(P.yaw) * m.range)); tp.y = terrainH(tp.x, tp.z) + 1;
    const s = toScreen(tp, W, H);
    if (s) { o.strokeStyle = 'rgba(255,200,80,.9)'; o.lineWidth = 1.5 * D; o.beginPath(); o.arc(s[0], s[1], 9 * D, 0, TAU); o.moveTo(s[0] - 14 * D, s[1]); o.lineTo(s[0] + 14 * D, s[1]); o.stroke(); }
  }
  if (B.lastMortar && B.t < B.lastMortar.t + 15) {
    const s = toScreen(_v.set(B.lastMortar.pos.x, terrainH(B.lastMortar.pos.x, B.lastMortar.pos.z) + 1, B.lastMortar.pos.z), W, H);
    if (s) { o.strokeStyle = B.t < B.lastMortar.t ? 'rgba(255,220,120,.8)' : 'rgba(255,120,60,.8)'; o.lineWidth = 1.5 * D; o.beginPath(); o.arc(s[0], s[1], 6 * D, 0, TAU); o.stroke(); o.fillStyle = o.strokeStyle; o.font = 10 * D + 'px monospace'; o.textAlign = 'center'; o.fillText(B.t < B.lastMortar.t ? 'подлёт ' + Math.ceil(B.lastMortar.t - B.t) + ' с' : 'разрыв', s[0], s[1] - 10 * D); }
  }
  const R = Math.min(W, H) * 0.32;
  for (const d of B.dirs) {
    const a = d.a - Math.PI / 2;
    o.strokeStyle = 'rgba(255,60,40,' + Math.min(1, d.t).toFixed(2) + ')'; o.lineWidth = 6 * D;
    o.beginPath(); o.arc(W / 2, H / 2, R, a - 0.25, a + 0.25); o.stroke();
  }
};
})();

/* Кабина вертолёта изнутри: места лётчика и стрелка — стенки, переплёт фонаря, приборная доска с живыми приборами, ручка управления, «шаг-газ», руки.
   Плавность головы и рычагов — пружина из проекта Sketchbook (c) 2020 swift502, MIT, см. js/sketchbook.LICENSE. Остальное нарисовано здесь же, без внешних моделей. */
(function () {
'use strict';
const V3 = THREE.Vector3, TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/* --- пружина (Sketchbook: SpringSimulator / spring) --- */
class Spring {
  constructor(mass, damping) { this.m = mass; this.d = damping; this.p = this.q = 0; this.v = 0; this.target = 0; this.off = 0; this.pos = 0; }
  tick(dt) {
    this.off += Math.min(dt, 0.1);
    while (this.off >= 1 / 60) { this.off -= 1 / 60; this.q = this.p; this.v = (this.v + (this.target - this.p) / this.m) * this.d; this.p += this.v; }
    return (this.pos = this.q + (this.p - this.q) * this.off * 60);
  }
}
/* --- сборка геометрии с цветом по вершинам --- */
const IN = 0x4d8f8c, IN2 = 0x3f7775, DK = 0x1d2022, GR = 0x3a3f42, MT = 0x8d9496, LE = 0x3b3228;
const box = (w, h, d, x, y, z, c, rx, ry, rz) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return [g, c]; };
const ball = (r, x, y, z, c, sx, sy, sz) => { const g = new THREE.SphereGeometry(r, 9, 7); g.scale(sx || 1, sy || 1, sz || 1); g.translate(x, y, z); return [g, c]; };
const _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _up = new V3(0, 1, 0);
// брусок или трубка между двумя точками
function bar(a, b, t, c, round, t2) {
  const p = new V3().fromArray(a), q = new V3().fromArray(b), L = p.distanceTo(q), g = round ? new THREE.CylinderGeometry(t2 || t, t, L, 8) : new THREE.BoxGeometry(t, L, t2 || t);
  g.applyMatrix4(_m4.makeRotationFromQuaternion(_q.setFromUnitVectors(_up, q.clone().sub(p).normalize()))); g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2); return [g, c];
}
function weld(items) {
  const gs = items.map(([g, c]) => [g.index ? g.toNonIndexed() : g, c]); let n = 0; for (const [g] of gs) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), cc = new THREE.Color(); let o = 0;
  for (const [g, c] of gs) {
    const k = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); cc.setHex(c);
    for (let i = 0; i < k; i++) { const j = (o + i) * 3, f = 0.72 + 0.28 * clamp((g.attributes.position.array[i * 3 + 1] - 1.3) / 1.3, 0, 1); col[j] = cc.r * f; col[j + 1] = cc.g * f; col[j + 2] = cc.b * f; }
    o += k;
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setAttribute('color', new THREE.BufferAttribute(col, 3)); G.computeBoundingSphere(); return G;
}
const inM = new THREE.MeshLambertMaterial({ vertexColors: true }), glM = new THREE.MeshBasicMaterial({ color: 0xbfe0e2, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false, fog: false });
const rfM = new THREE.MeshBasicMaterial({ color: 0x9fe8b0, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false }), ndM = new THREE.MeshBasicMaterial({ color: 0xf4f1e4, fog: false });
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o; };
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; };
/* --- приборная доска: циферблаты рисуются один раз, стрелки — отдельные плоскости --- */
// шкала: 0 — внизу слева, максимум — внизу справа (270°)
function dial(x, d) {
  const { cx, cy, r } = d; x.save(); x.translate(cx, cy);
  x.fillStyle = '#0c0d0e'; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.lineWidth = r * 0.09; x.strokeStyle = '#4a5053'; x.stroke(); x.lineWidth = 2; x.strokeStyle = '#8b9396'; x.beginPath(); x.arc(0, 0, r * 1.05, 0, TAU); x.stroke();
  x.strokeStyle = x.fillStyle = '#eceadb'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const a0 = d.full ? -Math.PI / 2 : Math.PI * 0.75, A = d.full ? TAU : Math.PI * 1.5;
  if (d.red) { x.strokeStyle = '#d8452f'; x.lineWidth = r * 0.08; x.beginPath(); x.arc(0, 0, r * 0.88, a0 + A * d.red[0], a0 + A * d.red[1]); x.stroke(); x.strokeStyle = '#eceadb'; }
  for (let i = 0; i <= d.n * d.sub; i++) { const a = a0 + A * i / (d.n * d.sub), big = i % d.sub === 0; x.lineWidth = big ? 3 : 1.5; x.beginPath(); x.moveTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92); x.lineTo(Math.cos(a) * r * (big ? 0.76 : 0.84), Math.sin(a) * r * (big ? 0.76 : 0.84)); x.stroke(); }
  x.font = '600 ' + Math.round(r * 0.23) + 'px sans-serif'; d.lab.forEach((t, i) => { const a = a0 + A * i / (d.full ? d.lab.length : d.lab.length - 1); x.fillText(t, Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58); });
  x.font = '600 ' + Math.round(r * 0.19) + 'px sans-serif'; x.fillStyle = '#b9bcae'; x.fillText(d.name, 0, r * (d.full ? 0.28 : 0.42)); x.restore();
}
function adiTex() {
  const c = cvs(256, 512), x = c.getContext('2d'); x.fillStyle = '#4f9fd0'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#6b4a2b'; x.fillRect(0, 256, 256, 256); x.fillStyle = '#fff'; x.fillRect(0, 254, 256, 4);
  x.font = '600 15px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let d = -40; d <= 40; d += 5) if (d) { const y = 256 - d * 4.3, w = d % 10 ? 22 : 46; x.fillRect(128 - w / 2, y - 1, w, 2); if (d % 10 === 0) { x.fillText(Math.abs(d), 128 - w / 2 - 14, y); x.fillText(Math.abs(d), 128 + w / 2 + 14, y); } }
  const t = tex(c); t.repeat.set(1, 0.5); t.center.set(0.5, 0.5); return t;
}
// P: размеры доски в метрах и пикселях, циферблаты, авиагоризонт, экраны
function panel(P, u) {
  const g = new THREE.Group(), c = cvs(P.pw, P.ph), x = c.getContext('2d'), k = P.w / P.pw, at = (px, py) => [(px - P.pw / 2) * k, (P.ph / 2 - py) * k];
  x.fillStyle = '#24302f'; x.fillRect(0, 0, P.pw, P.ph); x.strokeStyle = '#151a1a'; x.lineWidth = 6; x.strokeRect(3, 3, P.pw - 6, P.ph - 6);
  x.fillStyle = '#8b9396'; for (const [a, b] of [[14, 14], [P.pw - 14, 14], [14, P.ph - 14], [P.pw - 14, P.ph - 14]]) { x.beginPath(); x.arc(a, b, 5, 0, TAU); x.fill(); }
  for (const s of P.sw || []) for (let i = 0; i < s[2]; i++) { const a = s[0] + i * 21, b = s[1]; x.fillStyle = '#101314'; x.beginPath(); x.arc(a, b, 7, 0, TAU); x.fill(); x.fillStyle = '#d7d9d2'; x.fillRect(a - 2, b - (i % 3 ? 11 : 1), 4, 11); }
  u.nd = {};
  for (const d of P.dials) {
    dial(x, d); const L = d.r * 0.8 * k, ng = new THREE.BufferGeometry(), w = Math.max(0.0022, d.r * 0.05 * k);
    ng.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-w, -L * 0.22, 0, w, -L * 0.22, 0, w * 0.35, L, 0, -w, -L * 0.22, 0, w * 0.35, L, 0, -w * 0.35, L, 0]), 3));
    const n = mesh(ng, ndM), p = at(d.cx, d.cy); n.position.set(p[0], p[1], 0.004); g.add(n); u.nd[d.id] = n;
  }
  const fc = new THREE.MeshBasicMaterial({ map: tex(c), fog: false }); u.face = fc; g.add(mesh(new THREE.PlaneGeometry(P.w, P.ph * k), fc));
  if (P.adi) {
    const a = P.adi, p = at(a.cx, a.cy), t = adiTex(), m = new THREE.MeshBasicMaterial({ map: t, fog: false }), d = mesh(new THREE.CircleGeometry(a.r * k, 28), m); d.position.set(p[0], p[1], 0.003); g.add(d); u.adi = t; u.adiM = m;
    const rg = mesh(new THREE.RingGeometry(a.r * k * 0.98, a.r * k * 1.1, 28), new THREE.MeshBasicMaterial({ color: 0x3b4144, fog: false })); rg.position.set(p[0], p[1], 0.005); g.add(rg);
    const am = mesh(weldFlat([[-0.62, -0.03, -0.2, 0.03], [0.2, -0.03, 0.62, 0.03], [-0.04, -0.04, 0.04, 0.04]], a.r * k), new THREE.MeshBasicMaterial({ color: 0xffb02e, fog: false })); am.position.set(p[0], p[1], 0.006); g.add(am);
  }
  const scr = (r, id) => { const q = cvs(160, 160); q.getContext('2d', { willReadFrequently: true });   // холст в обычной памяти: иначе каждая загрузка в текстуру останавливает видеочип
    const t = tex(q); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; const m = new THREE.MeshBasicMaterial({ map: t, fog: false }), p = at(r[0] + r[2] / 2, r[1] + r[2] / 2), o = mesh(new THREE.PlaneGeometry(r[2] * k, r[2] * k), m); o.position.set(p[0], p[1], 0.004); g.add(o);
    const f = mesh(new THREE.PlaneGeometry(r[2] * k * 1.1, r[2] * k * 1.1), new THREE.MeshBasicMaterial({ color: 0x0b0c0d, fog: false })); f.position.set(p[0], p[1], 0.002); g.add(f); u[id] = { c: q, x: q.getContext('2d'), t, m, key: '', T: 0 }; };
  if (P.map) scr(P.map, 'map'); if (P.info) scr(P.info, 'info');
  return g;
}
function weldFlat(rs, s) { const a = []; for (const [x0, y0, x1, y1] of rs) a.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a.map((v) => v * s)), 3)); return g; }
const spd = (cx, cy, r) => ({ id: 'sp', cx, cy, r, n: 7, sub: 5, lab: ['0', '50', '100', '150', '200', '250', '300', '350'], name: 'км/ч', max: 350, red: [0.66, 1] });
const alt = (cx, cy, r) => ({ id: 'al', cx, cy, r, n: 10, sub: 2, lab: ['0', '20', '40', '60', '80', '100', '120', '140', '160', '180', '200'], name: 'высота', max: 200, red: [0, 0.1] });
const hdg = (cx, cy, r) => ({ id: 'hd', cx, cy, r, n: 12, sub: 3, full: true, lab: ['С', '3', '6', 'В', '12', '15', 'Ю', '21', '24', 'З', '30', '33'], name: 'курс' });
const SL = 0x59604a;   // рукав
/* --- место лётчика --- */
function pilot(u, team) {
  const g = new THREE.Group(), it = [];
  // ванна кабины
  it.push(box(1.06, 0.04, 1.5, 0, 1.6, -2.9, GR), box(1.06, 0.9, 0.04, 0, 2.02, -3.62, IN2), box(1.16, 1.05, 0.05, 0, 2.1, -2.18, IN), box(1.0, 0.5, 0.05, 0, 2.85, -2.2, IN));
  for (const s of [-1, 1]) {
    it.push(box(0.05, 0.72, 1.45, s * 0.53, 1.95, -2.9, IN), box(0.1, 0.035, 1.42, s * 0.52, 2.325, -2.9, DK));
    // боковой пульт: щитки, тумблеры, рукоятки
    it.push(box(0.17, 0.42, 0.95, s * 0.425, 1.84, -2.98, IN2), box(0.15, 0.015, 0.9, s * 0.425, 2.055, -2.98, GR));
    for (let i = 0; i < 6; i++) { it.push(box(0.12, 0.012, 0.1, s * 0.425, 2.066, -3.34 + i * 0.145, DK)); for (let j = -1; j <= 1; j++) it.push(box(0.008, 0.03, 0.008, s * 0.425 + j * 0.035, 2.085, -3.34 + i * 0.145, MT, (i + j) % 2 ? 0.4 : -0.4)); }
    it.push(box(0.012, 0.16, 0.22, s * 0.5, 2.18, -2.75, GR), box(0.02, 0.05, 0.05, s * 0.49, 2.2, -3.1, 0xb53a2a), bar([s * 0.5, 2.28, -3.3], [s * 0.5, 1.9, -2.4], 0.016, DK, true));
    // переплёт фонаря
    it.push(bar([s * 0.24, 2.5, -3.62], [s * 0.22, 2.98, -3.2], 0.032, IN2), bar([s * 0.53, 2.33, -3.6], [s * 0.4, 2.96, -3.12], 0.036, IN2), bar([s * 0.53, 2.33, -2.42], [s * 0.36, 2.99, -2.42], 0.045, IN2));
    it.push(bar([s * 0.22, 2.98, -3.2], [s * 0.4, 2.96, -3.12], 0.03, IN2), bar([s * 0.4, 2.96, -3.12], [s * 0.37, 3.0, -2.3], 0.034, IN2), bar([s * 0.24, 2.5, -3.62], [s * 0.53, 2.33, -3.6], 0.03, IN2));
    it.push(box(0.05, 0.09, 0.03, s * 0.47, 2.62, -2.44, MT));   // замок двери
    // ноги и педали
    it.push(bar([s * 0.1, 1.98, -2.5], [s * 0.17, 2.03, -3.14], 0.085, SL, true, 0.066), ball(0.072, s * 0.17, 2.02, -3.15, SL), bar([s * 0.17, 2.0, -3.15], [s * 0.15, 1.7, -3.46], 0.06, SL, true, 0.05), box(0.09, 0.09, 0.22, s * 0.15, 1.68, -3.48, 0x1b1a18, 0.35));
  }
  it.push(bar([-0.22, 2.98, -3.2], [0.22, 2.98, -3.2], 0.034, IN2), box(0.76, 0.03, 0.78, 0, 3.02, -2.72, IN), box(0.3, 0.05, 0.2, 0, 2.98, -2.75, GR), box(0.05, 0.03, 0.03, 0.06, 2.95, -2.72, 0xb53a2a));
  // кресло
  it.push(box(0.5, 0.1, 0.5, 0, 1.86, -2.6, LE), box(0.5, 0.66, 0.1, 0, 2.2, -2.33, LE, -0.08), box(0.3, 0.2, 0.09, 0, 2.66, -2.3, LE), box(0.04, 0.5, 0.02, -0.12, 2.2, -2.4, MT, -0.08), box(0.04, 0.5, 0.02, 0.12, 2.2, -2.4, MT, -0.08));
  // козырёк доски и прицел АСП-17 с отражателем
  it.push(box(1.02, 0.022, 0.2, 0, 2.475, -3.5, DK, 0.05), box(1.02, 0.05, 0.02, 0, 2.46, -3.4, DK), box(0.15, 0.07, 0.2, 0, 2.515, -3.47, GR), box(0.1, 0.03, 0.1, 0, 2.56, -3.45, DK), bar([-0.08, 2.53, -3.44], [-0.08, 2.675, -3.5], 0.009, DK), bar([0.08, 2.53, -3.44], [0.08, 2.675, -3.5], 0.009, DK), box(0.06, 0.05, 0.04, 0.02, 2.505, -3.36, 0x55605f));
  // стойка вентилятора
  it.push(bar([0.43, 2.48, -3.52], [0.42, 2.555, -3.5], 0.008, MT, true));
  g.add(mesh(weld(it), inM));
  const rf = mesh(new THREE.PlaneGeometry(0.155, 0.15), rfM); rf.position.set(0, 2.605, -3.47); rf.rotation.x = -0.4; g.add(rf);
  // стёкла
  const gp = mesh(new THREE.PlaneGeometry(0.46, 0.64), glM); gp.position.set(0, 2.74, -3.41); gp.rotation.x = -0.72 + 0.0; g.add(gp);
  for (const s of [-1, 1]) { const q = mesh(new THREE.PlaneGeometry(0.72, 0.66), glM); q.position.set(s * 0.46, 2.65, -2.78); q.rotation.set(0, s * Math.PI / 2, 0); q.rotateX(s * 0); g.add(q); }
  const P = panel({ w: 1.0, pw: 1024, ph: 352, dials: [spd(330, 96, 76), alt(694, 96, 76), { id: 'rp', cx: 140, cy: 84, r: 64, n: 11, sub: 2, lab: ['0', '20', '40', '60', '80', '100'], name: 'винт %', max: 110, red: [0.94, 1] }, { id: 'vy', cx: 884, cy: 84, r: 64, n: 6, sub: 5, lab: ['15', '10', '5', '0', '5', '10', '15'], name: 'м/с', max: 30 }, hdg(512, 276, 60), { id: 'en', cx: 340, cy: 254, r: 52, n: 5, sub: 2, lab: ['0', '20', '40', '60', '80', '100'], name: 'двиг.', max: 100, red: [0, 0.5] }, { id: 'hp', cx: 684, cy: 254, r: 52, n: 5, sub: 2, lab: ['0', '20', '40', '60', '80', '100'], name: 'планер', max: 100, red: [0, 0.3] }],
    adi: { cx: 512, cy: 104, r: 92 }, map: [824, 176, 164], info: [36, 176, 164], sw: [[222, 318, 7], [590, 330, 9], [218, 200, 2], [770, 200, 2]] }, u);
  P.position.set(0, 2.29, -3.5); P.rotation.x = -0.2; g.add(P);
  // ручка управления и правая рука
  const st = new THREE.Group(); st.position.set(0.01, 1.64, -3.2); st.scale.setScalar(1.12); st.add(mesh(weld([bar([0, 0, 0], [0, 0.34, 0.05], 0.014, MT, true), box(0.04, 0.13, 0.045, 0, 0.4, 0.05, DK), box(0.05, 0.03, 0.05, 0, 0.47, 0.045, DK), box(0.012, 0.014, 0.012, 0.012, 0.49, 0.04, 0xc23a28),
    ball(0.05, 0.012, 0.41, 0.075, 0x2a2622, 0.95, 1.25, 1), box(0.05, 0.03, 0.05, -0.02, 0.44, 0.03, 0x2a2622), bar([0.02, 0.4, 0.11], [0.24, 0.44, 0.46], 0.042, SL, true, 0.055)]), inM)); g.add(st); u.stick = st;
  // «шаг-газ» и левая рука
  const co = new THREE.Group(); co.position.set(-0.31, 1.72, -2.6); co.add(mesh(weld([bar([0, 0, 0], [0, 0.17, -0.34], 0.016, MT, true), bar([0, 0.16, -0.32], [0, 0.215, -0.43], 0.024, DK, true), box(0.05, 0.05, 0.05, 0, 0.225, -0.45, GR), ball(0.048, 0, 0.21, -0.385, 0x2a2622, 1, 0.95, 1.25), bar([0, 0.215, -0.34], [-0.04, 0.36, 0.1], 0.042, SL, true, 0.055)]), inM)); g.add(co); u.coll = co;
  // вентилятор
  const fn = new THREE.Group(); fn.position.set(0.42, 2.585, -3.49); fn.scale.setScalar(0.68); const ring = new THREE.TorusGeometry(0.05, 0.004, 5, 18); fn.add(mesh(weld([[ring, MT]]), inM)); const bl = mesh(weld([0, 1, 2].map((i) => { const a = i * TAU / 3; return box(0.042, 0.022, 0.003, Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0, 0x2f6f8f, 0.5, 0, a); })), inM); fn.add(bl); fn.rotation.y = -0.5; g.add(fn); u.fan = bl;
  u.eye = [0, 2.7, -2.82]; return g;
}
/* --- место стрелка --- */
function gunner(u) {
  const g = new THREE.Group(), it = [];
  it.push(box(1.0, 0.04, 1.7, 0, 1.2, -4.6, GR), box(0.96, 0.8, 0.04, 0, 1.62, -5.3, IN2), box(1.1, 1.4, 0.05, 0, 1.85, -3.82, IN));
  for (const s of [-1, 1]) {
    it.push(box(0.05, 0.8, 1.6, s * 0.49, 1.6, -4.55, IN), box(0.1, 0.035, 1.55, s * 0.485, 2.0, -4.55, DK), box(0.15, 0.4, 0.8, s * 0.4, 1.56, -4.6, IN2), box(0.13, 0.014, 0.76, s * 0.4, 1.765, -4.6, GR));
    for (let i = 0; i < 5; i++) { it.push(box(0.1, 0.012, 0.1, s * 0.4, 1.777, -4.9 + i * 0.15, DK)); for (let j = -1; j <= 1; j++) it.push(box(0.008, 0.03, 0.008, s * 0.4 + j * 0.03, 1.795, -4.9 + i * 0.15, MT, (i + j) % 2 ? 0.4 : -0.4)); }
    it.push(bar([s * 0.2, 2.06, -5.3], [s * 0.19, 2.56, -4.9], 0.03, IN2), bar([s * 0.49, 2.01, -5.26], [s * 0.38, 2.56, -4.84], 0.034, IN2), bar([s * 0.49, 2.01, -4.12], [s * 0.38, 2.6, -4.12], 0.045, IN2), bar([s * 0.38, 2.56, -4.84], [s * 0.38, 2.6, -3.9], 0.034, IN2), bar([s * 0.19, 2.56, -4.9], [s * 0.38, 2.56, -4.84], 0.03, IN2), bar([s * 0.2, 2.06, -5.3], [s * 0.49, 2.01, -5.26], 0.03, IN2));
    it.push(bar([s * 0.1, 1.62, -4.2], [s * 0.15, 1.64, -4.72], 0.085, SL, true, 0.07), bar([s * 0.15, 1.62, -4.72], [s * 0.13, 1.28, -5.05], 0.062, SL, true, 0.05), box(0.09, 0.09, 0.24, s * 0.13, 1.28, -5.1, 0x1b1a18, 0.3));
  }
  it.push(bar([-0.19, 2.56, -4.9], [0.19, 2.56, -4.9], 0.034, IN2), box(0.76, 0.03, 0.8, 0, 2.62, -4.28, IN), box(0.48, 0.1, 0.46, 0, 1.48, -4.3, LE), box(0.48, 0.7, 0.1, 0, 1.85, -4.0, LE, -0.08), box(0.28, 0.2, 0.09, 0, 2.28, -3.95, LE));
  it.push(box(0.92, 0.022, 0.18, 0, 2.075, -5.2, DK, 0.05), box(0.92, 0.045, 0.02, 0, 2.06, -5.11, DK));
  // оптический визир справа
  it.push(box(0.2, 0.24, 0.26, 0.28, 1.93, -5.05, GR), bar([0.28, 2.02, -4.94], [0.24, 2.03, -4.82], 0.035, DK, true, 0.045), box(0.1, 0.05, 0.05, 0.24, 2.035, -4.81, 0x141414), box(0.05, 0.02, 0.05, 0.34, 2.06, -5.0, 0xb53a2a));
  g.add(mesh(weld(it), inM));
  const gp = mesh(new THREE.PlaneGeometry(0.4, 0.64), glM); gp.position.set(0, 2.31, -5.1); gp.rotation.x = -0.67; g.add(gp);
  const P = panel({ w: 0.62, pw: 768, ph: 256, dials: [spd(262, 128, 78), alt(436, 128, 78), hdg(606, 128, 78)], info: [14, 46, 160], sw: [[200, 238, 12]] }, u); P.position.set(-0.13, 1.94, -5.18); P.rotation.x = -0.25; g.add(P);
  // рукоятки наведения с руками
  const st = new THREE.Group(); st.position.set(0, 1.56, -4.86); st.add(mesh(weld([bar([0, -0.3, 0], [0, 0.16, 0], 0.022, MT, true), box(0.26, 0.05, 0.06, 0, 0.18, 0, DK), ...[-1, 1].flatMap((s) => [bar([s * 0.14, 0.13, 0], [s * 0.14, 0.27, 0.02], 0.016, DK, true), ball(0.045, s * 0.14, 0.2, 0.02, 0x2a2622, 0.95, 1.2, 1), bar([s * 0.15, 0.19, 0.05], [s * 0.34, 0.2, 0.44], 0.042, SL, true, 0.055)])]), inM)); g.add(st); u.stick = st;
  u.eye = [0, 2.36, -4.4]; return g;
}
const CACHE = {};
function get(seat) {
  if (CACHE[seat]) return CACHE[seat];
  const u = { seat }; u.g = seat === 'gun' ? gunner(u) : pilot(u); u.hx = new Spring(18, 0.78); u.hy = new Spring(14, 0.76); u.hz = new Spring(18, 0.78); u.sx = new Spring(10, 0.7); u.sy = new Spring(10, 0.7); u.sc = new Spring(12, 0.7); u.av = new V3(); u.nT = 0;
  return (CACHE[seat] = u);
}
const ROT = (f) => Math.PI * 0.75 - Math.PI * 1.5 * clamp(f, 0, 1);
/* s: скорость sp м/с, vy, alt, rot, yaw, pitch, roll, eng, hp (0..1), thr, str, vz, nar, upk, am, fire, whl, gunner, land, night; mm — холст мини-карты */
function tick(u, s, dt) {
  const k = (a, b, r) => a + (b - a) * Math.min(1, dt * r), n = u.nd, c = u.cur || (u.cur = { sp: 0, al: 0, vy: 0, rp: 0, en: 0, hp: 0 });
  c.sp = k(c.sp, Math.abs(s.sp) * 3.6, 5); c.al = k(c.al, s.alt, 5); c.vy = k(c.vy, s.vy, 4); c.rp = k(c.rp, s.rot * 100, 5); c.en = k(c.en, s.eng * 100 * (s.rot > 0.1 ? 1 : 0), 2); c.hp = k(c.hp, s.hp * 100, 3);
  if (n.sp) n.sp.rotation.z = ROT(c.sp / 350); if (n.al) n.al.rotation.z = ROT(c.al / 200); if (n.rp) n.rp.rotation.z = ROT(c.rp / 110); if (n.vy) n.vy.rotation.z = ROT((c.vy + 15) / 30); if (n.en) n.en.rotation.z = ROT(c.en / 100); if (n.hp) n.hp.rotation.z = ROT(c.hp / 100);
  if (n.hd) n.hd.rotation.z = s.yaw;   // шкала неподвижна, стрелка — курс; yaw растёт против часовой
  if (u.adi) { u.adi.rotation = s.roll; u.adi.offset.y = clamp(s.pitch * 57.3, -35, 35) * 4.3 / 512; }
  const L = s.night ? 0.42 : 1; if (u.lit !== L) { u.lit = L; const q = s.night ? [L * 1.15, L * 0.72, L * 0.55] : [1, 1, 1]; u.face.color.setRGB(...q); ndM.color.setRGB(0.95 * q[0], 0.94 * q[1], 0.88 * q[2]); if (u.adiM) u.adiM.color.setRGB(...q); if (u.map) u.map.m.color.setScalar(s.night ? 0.55 : 1); glM.opacity = s.night ? 0.012 : 0.055; rfM.opacity = s.night ? 0.03 : 0.1; }
  u.sx.target = s.str; u.sy.target = s.thr; u.sc.target = s.vz || 0; u.sx.tick(dt); u.sy.tick(dt); u.sc.tick(dt);
  if (u.seat === 'gun') u.stick.rotation.set(-s.gp * 0.35, clamp(s.gy * 0.3, -0.35, 0.35), 0); else { u.stick.rotation.set(-u.sy.pos * 0.17, 0, -u.sx.pos * 0.17); u.coll.rotation.x = u.sc.pos * 0.16; u.fan.rotation.z += dt * 24; }
  if (u.map && (u.map.T -= dt) <= 0 && s.mm) { u.map.T = 0.7; const x = u.map.x; x.fillStyle = '#0a130d'; x.fillRect(0, 0, 160, 160); try { x.drawImage(s.mm, 0, 0, 160, 160); } catch (e) { /* карта ещё не готова */ } u.map.t.needsUpdate = true; }
  const I = u.info, bl = (performance.now() / 300 | 0) & 1;
  if (I) {
    const low = !s.land && s.alt < 12 && s.vy < -1, rows = u.seat === 'gun' ? [['12,7 мм', s.am]] : [['30 мм', s.g30], ['23 мм', s.upk], ['НАР', s.nar]];
    const lamps = [['ПОЖАР', s.fire, 1], ['ДВИГ.', s.eng < 0.5, 1], ['ХВОСТ', s.whl < 0.35, 1], ['ЗЕМЛЯ', low, 0], u.seat === 'gun' ? ['ЛЁТЧИК', s.mate, 2] : ['СТРЕЛОК', s.mate, 2], ['ВЗЛЁТ', s.rot >= 0.85 && s.land, 2]];
    const key = rows.map((r) => r[1]).join() + lamps.map((l) => (l[1] ? (l[2] === 1 ? 1 + bl : 1) : 0)).join('');
    if (key !== I.key && performance.now() > (I.at || 0)) {   // при стрельбе счётчик меняется на каждом выстреле: не чаще 3 раз в секунду
      I.at = performance.now() + 330;
      I.key = key; const x = I.x; x.fillStyle = '#0b100d'; x.fillRect(0, 0, 160, 160); x.textBaseline = 'middle';
      rows.forEach((r, i) => { const y = rows.length > 1 ? 13 + i * 22 : 32; x.font = '600 15px sans-serif'; x.textAlign = 'left'; x.fillStyle = '#9db8a4'; x.fillText(r[0], 8, y); x.font = '700 ' + (rows.length > 1 ? 21 : 24) + 'px monospace'; x.textAlign = 'right'; x.fillStyle = r[1] > 0 ? '#8dffa0' : '#ff6b52'; x.fillText(r[1], 152, y + 1); });
      lamps.forEach((l, i) => { const a = 6 + (i % 2) * 76, b = 68 + (i >> 1) * 30, on = l[1] && (l[2] !== 1 || bl); x.fillStyle = on ? (l[2] === 1 ? '#e2402c' : l[2] === 2 ? '#3fae5a' : '#e0a52c') : '#1c2320'; x.fillRect(a, b, 72, 26); x.font = '700 13px sans-serif'; x.textAlign = 'center'; x.fillStyle = on ? '#fff' : '#56625b'; x.fillText(l[0], a + 36, b + 14); });
      I.t.needsUpdate = true;
    }
  }
}
// смещение головы от перегрузок: вход — ускорение в осях машины
function head(u, ax, ay, az, dt, shake) {
  u.hx.target = clamp(-ax * 0.006, -0.05, 0.05); u.hy.target = clamp(-ay * 0.006, -0.05, 0.05); u.hz.target = clamp(-az * 0.008, -0.07, 0.05);
  const j = shake * (Math.random() - 0.5); return [u.hx.tick(dt), u.hy.tick(dt) + j, u.hz.tick(dt)];
}
SS.COCKPIT = { get, tick, head, Spring };
})();

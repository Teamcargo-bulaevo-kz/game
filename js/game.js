/* Степной снайпер — симулятор дальней стрельбы.
   Мир: ось -Z — направление стрельбы (север), +X — вправо (восток), +Y — вверх. Стрелок стартует в (0,0). */
(function () {
'use strict';

if (!window.THREE) { showErr('Не удалось загрузить графический движок (js/three.min.js).'); return; }
const V3 = THREE.Vector3;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
function showErr(msg) { const e = document.getElementById('err'); if (e) { e.textContent = msg; e.hidden = false; } }

const IS_TOUCH = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || ('ontouchstart' in window);

/* ---------------- шум и рельеф ---------------- */
function hash2(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
function fbm(x, z) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s / 0.9375;
}
let MAPM = 'range';
// лесные массивы и лесополосы карты боя (круги: x, z, r)
const FORESTS = [];
// сетка препятствий (стволы, камни): вертикальные цилиндры {x, z, r, y0, y1}
const OB = new Map(), OBC = 20, _obk = [];
function addObst(o) {
  for (let i = Math.floor((o.x - o.r) / OBC); i <= Math.floor((o.x + o.r) / OBC); i++) for (let j = Math.floor((o.z - o.r) / OBC); j <= Math.floor((o.z + o.r) / OBC); j++) { const k = i * 100003 + j; let a = OB.get(k); if (!a) OB.set(k, a = []); a.push(o); }
}
function obstHit(p0, p1) {
  if (!OB.size) return null;
  const dx = p1.x - p0.x, dz = p1.z - p0.z, A = dx * dx + dz * dz; if (A < 1e-8) return null;
  const n = Math.max(1, Math.ceil(Math.sqrt(A) / 9)); let best = null; _obk.length = 0;
  for (let i = 0; i <= n; i++) {
    const k = Math.floor((p0.x + dx * i / n) / OBC) * 100003 + Math.floor((p0.z + dz * i / n) / OBC);
    if (_obk.indexOf(k) >= 0) continue; _obk.push(k);
    const a = OB.get(k); if (!a) continue;
    for (const o of a) {
      const fx = p0.x - o.x, fz = p0.z - o.z, Bq = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - o.r * o.r, D = Bq * Bq - 4 * A * C;
      if (D < 0) continue;
      const t = (-Bq - Math.sqrt(D)) / (2 * A); if (t < 0 || t > 1) continue;
      const y = p0.y + (p1.y - p0.y) * t; if (y < o.y0 || y > o.y1) continue;
      if (best == null || t < best) best = t;
    }
  }
  return best;
}
(function () {
  [[-430, -1120, 170], [-290, -520, 105], [390, -1320, 190], [540, -470, 120], [-120, -1720, 150], [160, 380, 130], [-260, 300, 90], [640, -900, 110], [-650, -820, 120]].forEach((f) => FORESTS.push({ x: f[0], z: f[1], r: f[2] }));
  for (let x = -700; x <= 650; x += 22) if (Math.abs(x - 40) > 60) FORESTS.push({ x, z: -1540 + Math.sin(x / 90) * 6, r: 13, belt: true });   // дальняя лесополоса
  for (let x = -640; x <= -160; x += 22) FORESTS.push({ x, z: -330 + Math.sin(x / 70) * 5, r: 12, belt: true });                     // ближняя лесополоса (запад)
  for (let z = -255; z <= -35; z += 13) FORESTS.push({ x: 285 + 8 * Math.sin(z / 50), z, r: 9, belt: true, n: 10 });                 // густая посадка справа от высоты
})();
const KURGANS = [[-600, -430, 46, 5], [330, -600, 55, 6.5], [-160, -980, 40, 4.5], [520, -1150, 62, 7.5], [-600, -1450, 52, 6], [120, -1880, 46, 5], [680, -320, 40, 4], [-380, -700, 34, 3.5]];
const riverZ = (x) => -760 + 70 * Math.sin(x / 310) + 25 * Math.sin(x / 97);
const gullyX = (z) => 230 + 90 * Math.sin(z / 240);
function battleH(x, z) {
  let h = 5 + (fbm(x * 0.003 + 5, z * 0.003 - 2) - 0.5) * 10 + (fbm(x * 0.02 + 1, z * 0.02 + 9) - 0.5) * 1.4;
  // главная высота — холм с плато, траншеи на северном склоне
  const r = Math.hypot(x * 0.85, z - 40);
  h += 34 * (1 - smooth(95, 370, r)) + 4 * (1 - smooth(0, 140, r));
  // балка: от дальних холмов к восточному склону высоты
  const gm = smooth(-1900, -1700, z) * (1 - smooth(-430, -250, z));
  h -= 7 * (1 - smooth(5, 36, Math.abs(x - gullyX(z)))) * gm;
  // дальние холмы, откуда выходят роботы
  h += 26 * smooth(1500, 2300, -z) * fbm(x * 0.002, z * 0.002 + 3);
  // степь не плоская: увалы, гряды поперёк подхода (мёртвые зоны) и курганы
  const far = smooth(620, 900, r);
  h += far * ((fbm(x * 0.007 + 3, z * 0.007 - 4) - 0.5) * 7 + 3.6 * Math.pow(Math.max(0, Math.sin(z / 230 + Math.sin(x / 420) * 1.3)), 3));
  for (const k of KURGANS) { const dd = Math.hypot(x - k[0], z - k[1]); if (dd < k[2]) h += k[3] * Math.pow(1 - smooth(0, k[2], dd), 1.4); }
  // река
  const d = Math.abs(z - riverZ(x));
  h = lerp(-2.7, h, smooth(8, 42, d));
  return h;
}
const TH = { x0: -760, z0: -2350, s: 2, nx: 761, nz: 1476, a: null };
function battleHc(x, z) {
  const fx = (x - TH.x0) / TH.s, fz = (z - TH.z0) / TH.s;
  if (fx < 0 || fz < 0 || fx >= TH.nx - 1 || fz >= TH.nz - 1) return battleH(x, z);
  if (!TH.a) { TH.a = new Float32Array(TH.nx * TH.nz); TH.a.fill(NaN); }
  const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, A = TH.a, k = j * TH.nx + i;
  let h00 = A[k], h10 = A[k + 1], h01 = A[k + TH.nx], h11 = A[k + TH.nx + 1];
  if (h00 !== h00) h00 = A[k] = battleH(TH.x0 + i * TH.s, TH.z0 + j * TH.s);
  if (h10 !== h10) h10 = A[k + 1] = battleH(TH.x0 + (i + 1) * TH.s, TH.z0 + j * TH.s);
  if (h01 !== h01) h01 = A[k + TH.nx] = battleH(TH.x0 + i * TH.s, TH.z0 + (j + 1) * TH.s);
  if (h11 !== h11) h11 = A[k + TH.nx + 1] = battleH(TH.x0 + (i + 1) * TH.s, TH.z0 + (j + 1) * TH.s);
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}
// terrainG — земля без окопов (по ней едет техника), terrainH — с учётом вырытых окопов и их брустверов
function terrainG(x, z) { return MAPM === 'battle' ? battleHc(x, z) : rangeH(x, z); }
function terrainH(x, z) {
  if (MAPM !== 'battle') return rangeH(x, z);
  const h = battleHc(x, z);
  if (!PITS.length) return h;
  const i = (x - TH.x0) >> 3, j = (z - TH.z0) >> 3;
  return i >= 0 && j >= 0 && i < PITG.nx && j < PITG.nz && PITG.a[j * PITG.nx + i] ? pitH(x, z, h) : h;
}
/* ---------------- окопы: настоящие ямы в земле ----------------
   PITS: {x, z, a — угол (перед окопа смотрит в -n), hl/hw — половины длины и ширины, D — глубина, bh — высота бруствера} */
const PITS = [], PITG = { nx: 191, nz: 370, a: new Uint8Array(191 * 370) }, PIT_BW = 0.95;
function pitLoc(p, x, z, o) { const dx = x - p.x, dz = z - p.z; o[0] = dx * p.ux + dz * p.uz; o[1] = dx * p.nx + dz * p.nz; return o; }
const _pl = [0, 0];
const pitIn = (p, x, z, m) => { pitLoc(p, x, z, _pl); return Math.abs(_pl[0]) < p.hl + (m || 0) && Math.abs(_pl[1]) < p.hw + (m || 0); };
function pitAt(x, z, m) { for (const p of PITS) if (pitIn(p, x, z, m)) return p; return null; }
function pitH(x, z, h) {
  let b = 0;
  for (const p of PITS) {
    const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > p.R2) continue;
    pitLoc(p, x, z, _pl);
    const ax = Math.abs(_pl[0]) - p.hl, az = Math.abs(_pl[1]) - p.hw;
    if (ax < 0 && az < 0) return h - p.D;
    const d = ax > 0 && az > 0 ? Math.hypot(ax, az) : Math.max(ax, az);
    if (d < PIT_BW) { const f = p.bh * (_pl[1] < -p.hw * 0.5 ? 1 : _pl[1] > p.hw ? 0.3 : 0.7) * Math.sin(Math.PI * d / PIT_BW); if (f > b) b = f; }
  }
  return h + b;
}
// пуля или взгляд проходят у самого окопа: точная проверка стенок и бруствера с шагом 12 см; возвращает долю пути до земли
function pitSeg(a, b) {
  if (!PITS.length) return null;
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dz * dz, L = Math.sqrt(L2); if (L < 1e-4) return null;
  let best = null;
  for (const p of PITS) {
    const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2, tc = clamp(t, 0, 1), ex = a.x + dx * tc - p.x, ez = a.z + dz * tc - p.z;
    if (ex * ex + ez * ez > p.R2) continue;
    const qx = a.x + dx * t - p.x, qz = a.z + dz * t - p.z, w = Math.sqrt(Math.max(0, p.R2 - qx * qx - qz * qz)) / L, t0 = clamp(t - w, 0, 1), t1 = clamp(t + w, 0, 1);
    if (best != null && t0 > best) continue;
    if (Math.min(a.y + dy * t0, a.y + dy * t1) > p.y + p.top) continue;
    const n = Math.max(1, Math.ceil((t1 - t0) * L / 0.12));
    for (let i = 0; i <= n; i++) { const f = t0 + (t1 - t0) * i / n; if (a.y + dy * f < terrainH(a.x + dx * f, a.z + dz * f) - 0.01) { if (best == null || f < best) best = f; break; } }
  }
  return best;
}
function rangeH(x, z) {
  const ax = Math.abs(x);
  const corr = smooth(45, 260, ax);           // 0 — коридор стрельбища, 1 — вне его
  const big = (fbm(x * 0.0035 + 11, z * 0.0035 - 7) - 0.5) * 22;
  const small = (fbm(x * 0.025 + 3, z * 0.025 + 5) - 0.5) * 0.9 * (0.2 + 0.8 * corr);
  let h = big * (0.06 + 0.94 * corr) + small;
  h += clamp(-z, 0, 1800) * 0.006;           // стрельбище плавно поднимается к мишеням
  const r = Math.hypot(x * 0.8, z + 900);
  h += smooth(2000, 3400, r) * (40 + 50 * fbm(x * 0.0015, z * 0.0015));
  h += 1.2 * (1 - smooth(9, 26, Math.hypot(x * 0.35, z - 2)));   // огневой рубеж на насыпи
  return h;
}

/* ---------------- баллистика ---------------- */
// Стандартная функция сопротивления G7 (Cd от числа Маха)
const G7M = [0, 0.5, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0];
const G7C = [0.1198, 0.1197, 0.1196, 0.1213, 0.1257, 0.1402, 0.2129, 0.3803, 0.4043, 0.4014, 0.3884, 0.3725, 0.3403, 0.3053, 0.2809, 0.2490, 0.2294, 0.2040, 0.1900];
function g7(m) {
  if (m <= 0) return G7C[0];
  for (let i = 1; i < G7M.length; i++) if (m < G7M[i]) { const t = (m - G7M[i - 1]) / (G7M[i] - G7M[i - 1]); return G7C[i - 1] + (G7C[i] - G7C[i - 1]) * t; }
  return G7C[G7C.length - 1];
}
// ускорение пули: сопротивление относительно воздуха (с ветром) + гравитация
function accel(vx, vy, vz, wx, wz, rho, snd, bcSI, out) {
  const rx = vx - wx, rz = vz - wz;
  const vr = Math.sqrt(rx * rx + vy * vy + rz * rz);
  const k = rho * g7(vr / snd) * Math.PI / (8 * bcSI) * vr;
  out[0] = -k * rx; out[1] = -k * vy - 9.80665; out[2] = -k * rz;
}
const STD = { rho: 1.225, snd: 340.3, t: 15 };
function airDensity(tC, pmm, hum) {
  const T = tC + 273.15, P = pmm * 133.322;
  const ps = 610.78 * Math.pow(10, 7.5 * tC / (tC + 237.3));
  const pv = hum / 100 * ps;
  return (P - pv) / (287.05 * T) + pv / (461.5 * T);
}
const spinDrift = (rf, t) => 0.0254 * 1.25 * (rf.sg + 1.2) * Math.pow(t, 1.83);

// Плоская траектория: x — дальность, y — вверх, z — вправо. cross — боковой ветер (м/с, вправо)
function simFlat(rf, ang, cross, rho, snd, mv, maxD, step) {
  const bcSI = rf.bc * 703.07, dt = 0.0005, A = [0, 0, 0];
  let x = 0, y = 0, z = 0, vx = mv * Math.cos(ang), vy = mv * Math.sin(ang), vz = 0, t = 0;
  const out = []; let next = step;
  while (t < 9) {
    const px = x, py = y, pz = z, pt = t, pv = Math.sqrt(vx * vx + vy * vy + vz * vz);
    accel(vx, vy, vz, 0, cross, rho, snd, bcSI, A);
    const hx = vx + A[0] * dt * 0.5, hy = vy + A[1] * dt * 0.5, hz = vz + A[2] * dt * 0.5;
    accel(hx, hy, hz, 0, cross, rho, snd, bcSI, A);
    const nx = vx + A[0] * dt, ny = vy + A[1] * dt, nz = vz + A[2] * dt;
    x += (vx + nx) * 0.5 * dt; y += (vy + ny) * 0.5 * dt; z += (vz + nz) * 0.5 * dt;
    vx = nx; vy = ny; vz = nz; t += dt;
    while (x >= next) {
      const f = (next - px) / (x - px);
      out.push({ D: next, y: py + (y - py) * f, z: pz + (z - pz) * f, t: pt + (t - pt) * f, v: pv + (Math.sqrt(vx * vx + vy * vy + vz * vz) - pv) * f });
      next += step;
      if (next > maxD) return out;
    }
  }
  return out;
}
function zeroAngle(rf) {
  if (rf._zero != null) return rf._zero;
  let lo = -0.002, hi = 0.012;
  for (let i = 0; i < 36; i++) {
    const m = (lo + hi) / 2;
    const r = simFlat(rf, m, 0, STD.rho, STD.snd, rf.mv, 100, 100);
    const y = r.length ? r[0].y : -9;
    if (y > rf.sh) hi = m; else lo = m;
  }
  return (rf._zero = (lo + hi) / 2);
}
// поправка по вертикали (рад) для стандартных условий — по ней размечен барабан ПСО и шевроны
function stdElev(rf, D) {
  if (!rf._std) rf._std = simFlat(rf, zeroAngle(rf), 0, STD.rho, STD.snd, rf.mv, 2000, 50);
  const tb = rf._std;
  if (D <= 50) return 0;
  const i = Math.min(tb.length - 1, Math.max(1, Math.floor(D / 50) - 1));
  const a = tb[i - 1] || tb[0], b = tb[i];
  const f = clamp((D - a.D) / (b.D - a.D || 1), 0, 1);
  const y = lerp(a.y, b.y, f) - rf.sh;
  return Math.atan(-y / D);
}

/* ---------------- данные: винтовки, прицелы, погода ---------------- */
const UNIT = { mrad: 0.001, moa: Math.PI / 180 / 60, thou: TAU / 6000 };
const UNAME = { mrad: 'мрад', moa: 'MOA', thou: 'тыс.' };
const SCOPES = {
  pso:    { id: 'pso',    name: 'ПСО-1 4×',          min: 4, max: 4,  unit: 'thou', click: 0.5,  maxW: 10, ret: 'pso',  note: 'тысячные, дальномерная шкала, барабан в сотнях метров' },
  mildot: { id: 'mildot', name: 'Mil-Dot 3–12×',     min: 3, max: 12, unit: 'mrad', click: 0.1,  maxE: 25, maxW: 10, ret: 'mildot', note: 'точки через 1 мрад, щелчок 0,1 мрад' },
  moa:    { id: 'moa',    name: 'MOA 4–16×',         min: 4, max: 16, unit: 'moa',  click: 0.25, maxE: 90, maxW: 30, ret: 'moa', note: 'риски через 2 MOA, щелчок 1/4 MOA' },
  tree:   { id: 'tree',   name: 'MRAD «Ёлка» 5–25×', min: 5, max: 25, unit: 'mrad', click: 0.1,  maxE: 30, maxW: 10, ret: 'tree', note: 'сетка выносов 0,2 мрад, ёлка на 10 мрад' },
};
const RIFLES = [
  { id: 'svd',   name: 'СВД',          full: 'Снайперская винтовка Драгунова', org: 'RU',   cal: '7,62×54R · 7Н1, 9,8 г',        mv: 830, bc: 0.187, g: 9.8,  sh: 0.065, mag: 10, cycle: 0.32, semi: true,  recoil: 1.0,  sg: 1.5, scope: 'pso',    disp: 0.30, look: 'svd' },
  { id: 'sv98',  name: 'СВ-98',        full: 'Магазинная снайперская винтовка', org: 'RU',  cal: '7,62×54R · 7Н14, 9,8 г',       mv: 820, bc: 0.205, g: 9.8,  sh: 0.055, mag: 10, cycle: 1.05, semi: false, recoil: 0.9,  sg: 1.6, scope: 'mildot', disp: 0.18, look: 'sv98' },
  { id: 't5000', name: 'ORSIS T-5000', full: 'Высокоточная винтовка', org: 'RU',              cal: '.338 Lapua Mag · 16,2 г',      mv: 900, bc: 0.322, g: 16.2, sh: 0.06,  mag: 5,  cycle: 1.15, semi: false, recoil: 1.45, sg: 1.9, scope: 'tree',   disp: 0.12, look: 't5000' },
  { id: 'm24',   name: 'M24 SWS',      full: 'Снайперская система, США', org: 'NATO',         cal: '7,62×51 NATO · M118LR, 11,3 г', mv: 790, bc: 0.243, g: 11.3, sh: 0.055, mag: 5,  cycle: 1.0,  semi: false, recoil: 0.95, sg: 1.7, scope: 'moa',    disp: 0.16, look: 'm24' },
  { id: 'awm',   name: 'AI AWM',       full: 'Магазинная винтовка, Великобритания', org: 'NATO', cal: '.338 Lapua Mag · 19,4 г',   mv: 830, bc: 0.381, g: 19.4, sh: 0.06,  mag: 5,  cycle: 1.15, semi: false, recoil: 1.55, sg: 2.0, scope: 'tree',   disp: 0.12, look: 'awm' },
  { id: 'm107',  name: 'Barrett M107', full: 'Крупнокалиберная самозарядная, США', org: 'NATO', cal: '12,7×99 NATO · 48,6 г',     mv: 855, bc: 0.50,  g: 48.6, sh: 0.075, mag: 10, cycle: 0.42, semi: true,  recoil: 2.1,  sg: 2.2, scope: 'mildot', disp: 0.25, look: 'm107' },
];
RIFLES.forEach((r) => { r.type = 'sniper'; });
RIFLES.push(
  { id: 'ak',  name: 'АК-74М', full: 'Автомат Калашникова', org: 'RU', type: 'auto', cal: '5,45×39 · 7Н6, 3,4 г', mv: 900, bc: 0.168, g: 3.4, sh: 0.045, mag: 30, rpm: 650, recoil: 0.3, sg: 1.4, scope: 'iron_ak', disp: 0.9, look: 'ak' },
  { id: 'pkm', name: 'ПКМ', full: 'Пулемёт Калашникова', org: 'RU', type: 'auto', cal: '7,62×54R · ЛПС, 9,6 г', mv: 825, bc: 0.19, g: 9.6, sh: 0.05, mag: 100, rpm: 650, recoil: 0.42, sg: 1.5, scope: 'iron_pkm', disp: 1.0, look: 'pkm' },
  { id: 'm4',  name: 'M4A1', full: 'Карабин, США', org: 'NATO', type: 'auto', cal: '5,56×45 NATO · M855, 4 г', mv: 910, bc: 0.151, g: 4.0, sh: 0.065, mag: 30, rpm: 800, recoil: 0.28, sg: 1.3, scope: 'iron_m4', disp: 0.8, look: 'm4' },
  { id: 'rpg', name: 'РПГ-7В', full: 'Ручной гранатомёт', org: 'RU', type: 'rocket', cal: 'ПГ-7ВЛ · кумулятивная граната', mv: 117, bc: 0.1, g: 2600, sh: 0, mag: 1, recoil: 0.6, sg: 0, scope: 'pgo', disp: 1.2, look: 'rpg' },
);
RIFLES.push(
  { id: 'rr',  name: 'Р-12 «Штурм»', full: 'Винтовка боевого робота', org: 'BOT', type: 'auto', cal: '7,62 мм · 9,5 г', mv: 820, bc: 0.2, g: 9.5, sh: 0.08, mag: 40, rpm: 600, recoil: 0.22, sg: 1.5, scope: 'holo', disp: 0.7, look: 'bot_rifle' },
  { id: 'rmg', name: 'П-30 «Вал»', full: 'Пулемёт тяжёлого робота', org: 'BOT', type: 'auto', cal: '7,62 мм · 12 г', mv: 850, bc: 0.25, g: 12, sh: 0.08, mag: 150, rpm: 720, recoil: 0.3, sg: 1.5, scope: 'holo', disp: 1.0, look: 'bot_mg' },
  { id: 'rsn', name: 'Р-50 «Жало»', full: 'Снайперская винтовка робота-разведчика', org: 'BOT', type: 'sniper', semi: true, cal: '8,6 мм · 14 г', mv: 1000, bc: 0.36, g: 14, sh: 0.08, mag: 8, cycle: 0.6, recoil: 0.6, sg: 2, scope: 'holo', disp: 0.15, look: 'bot_rifle' },
  { id: 'rrk', name: 'РК-4 «Залп»', full: 'Наплечная ракетная установка', org: 'BOT', type: 'rocket', cal: 'реактивная граната · 2,6 кг', mv: 117, bc: 0.1, g: 2600, sh: 0, mag: 4, recoil: 0.35, sg: 0, scope: 'holo_rk', disp: 1.0, look: 'bot_rk' },
);
RIFLES.push(
  { id: 'vss',  name: 'ВСС «Винторез»', full: 'Бесшумная снайперская винтовка', org: 'RU', type: 'sniper', silent: true, cal: '9×39 · СП-5, 16 г', mv: 290, bc: 0.19, g: 16.2, sh: 0.06, mag: 10, cycle: 0.25, semi: true, recoil: 0.45, sg: 1.5, scope: 'pso', disp: 0.45, look: 'vss' },
  { id: 'ksvk', name: 'КСВК', full: 'Крупнокалиберная снайперская винтовка', org: 'RU', type: 'sniper', cal: '12,7×108 · 7Н34, 59 г', mv: 840, bc: 0.36, g: 59, sh: 0.075, mag: 5, cycle: 1.4, semi: false, recoil: 2.3, sg: 2.0, scope: 'posp', disp: 0.3, look: 'ksvk' },
  { id: 'rpk', name: 'РПК-16', full: 'Ручной пулемёт', org: 'RU', type: 'auto', cal: '5,45×39 · 7Н24, барабан 95', mv: 930, bc: 0.17, g: 3.6, sh: 0.05, mag: 95, rpm: 700, recoil: 0.3, sg: 1.4, scope: 'iron_ak', disp: 0.8, look: 'rpk' },
);
RIFLES.push({ id: 'rpgs', name: 'РПГ-26 «Дым»', full: 'Одноразовый гранатомёт с дымовой гранатой', org: 'RU', type: 'rocket', smoke: true, cal: 'дымовая граната · завеса 30 м', mv: 117, bc: 0.1, g: 2600, sh: 0, mag: 1, recoil: 0.5, sg: 0, scope: 'pgo', disp: 1.2, look: 'rpg' });
RIFLES.push({ id: 'm82', name: 'Миномёт 82 мм', full: 'Батальонный миномёт', org: 'RU', type: 'mortar', mounted: true, cal: 'осколочная мина 3,1 кг', mv: 211, bc: 1, g: 3100, sh: 0, mag: 1, cycle: 3, recoil: 0, sg: 0, scope: 'iron_ak', disp: 0, look: 'm82' });
RIFLES.push({ id: 'kord', name: '«Корд» 12,7', full: 'Станковый крупнокалиберный пулемёт', org: 'RU', type: 'auto', mounted: true, cal: '12,7×108 · Б-32, 48 г', mv: 820, bc: 0.33, g: 48, sh: 0.1, mag: 150, rpm: 650, recoil: 0.18, sg: 1.8, scope: 'iron_kord', disp: 0.55, look: 'kord' });
// ГП-25 под АК, пистолет «Грач», гладкоствольная «Сайга-12» с картечью
RIFLES.push(
  { id: 'gp25', name: 'ГП-25 «Костёр»', full: 'Подствольный гранатомёт к АК', org: 'RU', type: 'rocket', gl: true, cal: 'ВОГ-25 · осколочная, 250 г', mv: 76, bc: 0.1, g: 250, sh: 0, mag: 1, recoil: 0.45, sg: 0, scope: 'iron_ak', disp: 1.0, look: 'akgp', rel: 2.2 },
  { id: 'pya', name: 'ПЯ «Грач»', full: 'Пистолет Ярыгина', org: 'RU', type: 'auto', semiOnly: true, cal: '9×19 · 7Н21, 5,4 г', mv: 460, bc: 0.13, g: 5.4, sh: 0.03, mag: 17, rpm: 400, recoil: 0.32, sg: 1.0, scope: 'iron_ak', disp: 2.2, look: 'pya', rel: 1.6 },
  { id: 'saiga', name: 'Сайга-12', full: 'Гладкоствольный карабин 12 к., картечь', org: 'RU', type: 'auto', semiOnly: true, pellets: 9, pelSpread: 22, cal: '12/70 · картечь 8,5 мм ×9', mv: 400, bc: 0.05, g: 3.5, sh: 0.045, mag: 8, rpm: 300, recoil: 0.85, sg: 1.0, scope: 'iron_ak', disp: 1.6, look: 'saiga', rel: 2.6 },
  { id: 'ags17', name: 'АГС-17 «Пламя»', full: 'Автоматический станковый гранатомёт (стрельба лёжа или с колена, навесом)', org: 'RU', type: 'auto', agl: true, gl: true, semiOnly: false, cal: 'ВОГ-17 · осколочная, 350 г', mv: 185, bc: 0.1, g: 350, sh: 0.02, mag: 29, rpm: 380, recoil: 0.5, sg: 0, scope: 'iron_ak', disp: 2.5, look: 'ags', rel: 6.5 },
  { id: 'ptrk', name: 'ПТРК «Метис-М»', full: 'Переносной ПТРК: ракета по проводам идёт туда, куда смотрит прицел', org: 'RU', type: 'rocket', atgm: true, cal: 'ПТУР 9М131 · тандемная БЧ', mv: 80, bc: 0.1, g: 13800, sh: 0, mag: 1, recoil: 0.3, sg: 0, scope: 'pgo', disp: 0.3, look: 'ptrk', rel: 5.5 },
);
// автоматы и штурмовые винтовки на выбор: наши и натовские. dt — диоптр, burst — отсечка вместо очереди
RIFLES.push(
  { id: 'akm', name: 'АКМ', full: 'Автомат Калашникова модернизированный', org: 'RU', type: 'auto', cal: '7,62×39 · 57-Н-231, 7,9 г', mv: 715, bc: 0.148, g: 7.9, sh: 0.045, mag: 30, rpm: 600, recoil: 0.44, sg: 1.45, scope: 'iron_ak', disp: 1.1, look: 'akm', snd: 0.92 },
  { id: 'ak12', name: 'АК-12', full: 'Автомат Калашникова, 2018', org: 'RU', type: 'auto', cal: '5,45×39 · 7Н39, 4,1 г', mv: 890, bc: 0.175, g: 4.1, sh: 0.055, mag: 30, rpm: 700, recoil: 0.25, sg: 1.4, scope: 'iron_m4', disp: 0.65, look: 'ak12', snd: 1.05 },
  { id: 'val', name: 'АС «Вал»', full: 'Автомат специальный, бесшумный', org: 'RU', type: 'auto', silent: true, cal: '9×39 · СП-6, 16 г', mv: 295, bc: 0.19, g: 16, sh: 0.06, mag: 20, rpm: 800, recoil: 0.36, sg: 1.5, scope: 'iron_ak', disp: 0.8, look: 'val' },
  { id: 'm16', name: 'M16A4', full: 'Винтовка, США: одиночный и отсечка по 3', org: 'NATO', type: 'auto', burst: 3, cal: '5,56×45 NATO · M855, 4 г', mv: 948, bc: 0.151, g: 4.0, sh: 0.065, mag: 30, rpm: 800, recoil: 0.24, sg: 1.3, scope: 'iron_m4', disp: 0.55, look: 'm16', snd: 1.08 },
  { id: 'hk416', name: 'HK416', full: 'Штурмовая винтовка, Германия', org: 'NATO', type: 'auto', cal: '5,56×45 NATO · M855A1, 4 г', mv: 890, bc: 0.152, g: 4.0, sh: 0.065, mag: 30, rpm: 850, recoil: 0.25, sg: 1.3, scope: 'iron_m4', disp: 0.68, look: 'hk416', snd: 1.12 },
  { id: 'scar', name: 'SCAR-H', full: 'Штурмовая винтовка, Бельгия', org: 'NATO', type: 'auto', cal: '7,62×51 NATO · M80, 9,5 г', mv: 780, bc: 0.2, g: 9.5, sh: 0.065, mag: 20, rpm: 600, recoil: 0.47, sg: 1.5, scope: 'iron_m4', disp: 0.65, look: 'scar', snd: 0.9 },
  { id: 'g3', name: 'G3A3', full: 'Автоматическая винтовка, Германия', org: 'NATO', type: 'auto', cal: '7,62×51 NATO · DM111, 9,5 г', mv: 800, bc: 0.2, g: 9.5, sh: 0.06, mag: 20, rpm: 550, recoil: 0.54, sg: 1.5, scope: 'iron_m4', disp: 0.75, look: 'g3', snd: 0.86 },
  { id: 'aug', name: 'AUG A3', full: 'Винтовка булл-пап, Австрия', org: 'NATO', type: 'auto', cal: '5,56×45 NATO · SS109, 4 г', mv: 930, bc: 0.151, g: 4.0, sh: 0.07, mag: 30, rpm: 700, recoil: 0.25, sg: 1.3, scope: 'iron_m4', disp: 0.6, look: 'aug', snd: 1.1, rel: 2.7 },
);
const AR_IDS = ['ak', 'akm', 'ak12', 'val', 'm16', 'm4', 'hk416', 'scar', 'g3', 'aug'];
// глушители: [длина, радиус]; «Вал» и «Винторез» бесшумны от рождения
const SILN = { ak: [0.19, 0.0195], akm: [0.2, 0.0205], ak12: [0.18, 0.0195], rpk: [0.2, 0.0205], m16: [0.17, 0.0185], m4: [0.17, 0.0185], hk416: [0.17, 0.019], scar: [0.21, 0.021], g3: [0.22, 0.021], aug: [0.17, 0.0185], svd: [0.25, 0.021], sv98: [0.24, 0.0215], m24: [0.23, 0.0215], t5000: [0.26, 0.023], awm: [0.27, 0.024], pya: [0.15, 0.0165] };
const supOn = (rf) => !!(SILN[rf.id] && S.sup && S.sup[rf.id]);
const quiet = (rf) => !!rf.silent || supOn(rf);
// оружие техники: КПВТ и спаренный ПКТ (БТР-80), «Корд» на турели «Тигра». Модель в руках не показывается — только прицел
RIFLES.push(
  { id: 'kpvt', name: 'КПВТ 14,5', full: 'Крупнокалиберный пулемёт Владимирова (БТР-80)', org: 'RU', type: 'auto', mounted: true, veh: true, alt: 'pkt', cal: '14,5×114 · Б-32, 64 г', mv: 1000, bc: 0.62, g: 64, sh: 0.05, mag: 50, mags0: 9, rpm: 580, recoil: 0.14, sg: 2.0, scope: 'pp61', disp: 0.42, look: 'kord', rel: 7.5 },
  { id: 'pkt', name: 'ПКТ 7,62', full: 'Спаренный пулемёт Калашникова танковый', org: 'RU', type: 'auto', mounted: true, veh: true, alt: 'kpvt', cal: '7,62×54R · ЛПС, 9,6 г', mv: 855, bc: 0.19, g: 9.6, sh: 0.05, mag: 250, mags0: 7, rpm: 700, recoil: 0.05, sg: 1.5, scope: 'pp61', disp: 0.5, look: 'kord', rel: 6 },
  { id: 'kordv', name: '«Корд» 12,7', full: 'Крупнокалиберный пулемёт на турели «Тигра»', org: 'RU', type: 'auto', mounted: true, veh: true, cal: '12,7×108 · Б-32, 48 г', mv: 820, bc: 0.33, g: 48, sh: 0.05, mag: 150, mags0: 3, rpm: 650, recoil: 0.16, sg: 1.8, scope: 'vk3', disp: 0.55, look: 'kord', rel: 6 },
  { id: '2a42', name: '2А42 30 мм', full: 'Автоматическая пушка 2А42 (БМП-2), ОФЗ', org: 'RU', type: 'auto', mounted: true, veh: true, alt: 'pkt', he: 1, cal: '30×165 · ОФЗ, 390 г', mv: 960, bc: 0.45, g: 390, sh: 0.05, mag: 40, mags0: 9, rpm: 300, recoil: 0.2, sg: 2.0, scope: 'pp61', disp: 0.5, look: 'kord', rel: 8 }
);
Object.assign(SCOPES, {
  pp61: { id: 'pp61', name: 'ПП-61АМ 2,6×', veh: true, min: 2.6, max: 2.6, unit: 'thou', click: 0.5, maxW: 0, drumMax: 20, ret: 'pp61' },
  vk3:  { id: 'vk3',  name: 'Оптический 3×', veh: true, min: 3, max: 3, unit: 'thou', click: 0.5, maxW: 0, drumMax: 15, ret: 'vk3' },
  reddot: { id: 'reddot', name: 'Коллиматор', iron: true, dot: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 10, fov: 46 },
  holosight: { id: 'holosight', name: 'Голографический', iron: true, dot: true, holo: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 10, fov: 46 },
  acog: { id: 'acog', name: 'ACOG 4×', min: 4, max: 4, unit: 'thou', click: 0.5, maxW: 0, drumMax: 8, ret: 'acog' },
  lpvo: { id: 'lpvo', name: 'Оптика 2–6×', min: 2, max: 6, unit: 'thou', click: 0.5, maxW: 0, drumMax: 10, ret: 'lpvo' },
  posp:   { id: 'posp',   name: 'ПОСП 8×42', min: 8, max: 8, unit: 'thou', click: 0.5, maxW: 10, ret: 'pso' },
  thermo: { id: 'thermo', name: 'Тепловизор 3–12×', min: 3, max: 12, unit: 'mrad', click: 0.1, maxE: 25, maxW: 10, ret: 'mildot', thermal: true },
  iron_kord: { id: 'iron_kord', name: 'Прицел «Корда» 1–20', iron: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 20, fov: 26 },
  holo:    { id: 'holo',    name: 'Цифровой прицел 2–6×', min: 2, max: 6, unit: 'mrad', click: 0.1, maxE: 20, maxW: 5, ret: 'holo' },
  holo_rk: { id: 'holo_rk', name: 'Цифровой прицел 2–6×', min: 2, max: 6, unit: 'mrad', click: 0.1, maxE: 0, maxW: 0, ret: 'holo', rocket: true },
  iron_ak:  { id: 'iron_ak',  name: 'Открытый прицел 1–10',  iron: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 10, fov: 44 },
  iron_pkm: { id: 'iron_pkm', name: 'Открытый прицел 1–15',  iron: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 15, fov: 46 },
  iron_m4:  { id: 'iron_m4',  name: 'Диоптр 1–6',            iron: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 6,  fov: 44 },
  iron_sn:  { id: 'iron_sn',  name: 'Открытый прицел (мушка)', iron: true, min: 1, max: 1, unit: 'thou', click: 0.5, maxW: 0, drumMax: 12, fov: 42 },
  pgo:      { id: 'pgo',      name: 'ПГО-7 2,7×', rocket: true, min: 2.7, max: 2.7, unit: 'thou', click: 0.5, maxW: 0, ret: 'pgo' },
});
const WEATHER = {
  clear:  { name: 'Ясно',     t: 22,  p: 745, h: 40, fog: 0.00029, top: 0x4f86c6, hor: 0xc8d5dd, sun: 1.05, hemi: 0.75, clouds: 0.35, rain: 0 },
  cloudy: { name: 'Облачно',  t: 13,  p: 738, h: 68, fog: 0.00036, top: 0x8693a1, hor: 0xbcc2c7, sun: 0.45, hemi: 0.9,  clouds: 1,    rain: 0 },
  fog:    { name: 'Туман',    t: 6,   p: 742, h: 97, fog: 0.0016,  top: 0xb5bbbd, hor: 0xc3c7c6, sun: 0.3,  hemi: 0.95, clouds: 0,    rain: 0 },
  rain:   { name: 'Дождь',    t: 10,  p: 731, h: 92, fog: 0.0008,  top: 0x5d666f, hor: 0x8f979c, sun: 0.25, hemi: 0.75, clouds: 1,    rain: 1 },
  heat:   { name: 'Жара',     t: 36,  p: 741, h: 18, fog: 0.00036, top: 0x5d8fc9, hor: 0xdcd9c6, sun: 1.2,  hemi: 0.72, clouds: 0.15, rain: 0 },
  cold:   { name: 'Мороз',    t: -14, p: 768, h: 75, fog: 0.00025, top: 0x6d95c4, hor: 0xd3dde5, sun: 0.85, hemi: 0.8,  clouds: 0.4,  rain: 0 },
  night:  { name: 'Ночь',     t: 7,   p: 746, h: 70, fog: 0.0011,  top: 0x02050c, hor: 0x111a26, sun: 0.16, hemi: 0.16, clouds: 0.25, rain: 0, sd: [0.35, 0.55, -0.5], sc: 0x9fb4d8, cc: 0x2a3340, night: 1 },
  dark:   { name: 'Кромешная ночь', t: 4, p: 748, h: 85, fog: 0.0019, top: 0x000000, hor: 0x020304, sun: 0.025, hemi: 0.04, clouds: 0.7, rain: 0, sd: [0.3, 0.45, -0.5], sc: 0x5a6a90, cc: 0x07080a, night: 1, dark: 1 },
  dawn:   { name: 'Рассвет',  t: 8,   p: 747, h: 88, fog: 0.00062, top: 0x58789f, hor: 0xeec7aa, sun: 0.85, hemi: 0.55, clouds: 0.3,  rain: 0, sd: [0.82, 0.12, 0.35], sc: 0xffc497, cc: 0xffdcc6 },
  dusk:   { name: 'Закат',    t: 15,  p: 744, h: 55, fog: 0.00034, top: 0x34507e, hor: 0xe9a674, sun: 1.0,  hemi: 0.5,  clouds: 0.55, rain: 0, sd: [-0.8, 0.13, -0.3], sc: 0xffa462, cc: 0xffc29a },
};
const WINDS = {
  calm: { name: 'Штиль', base: [0, 1] }, light: { name: 'Слабый', base: [1.5, 3.5] },
  moderate: { name: 'Умеренный', base: [3.5, 6.5] }, strong: { name: 'Сильный', base: [7, 11] }, random: { name: 'Случайный', base: [0, 11] },
};
const QUALITY = {
  low:  { name: 'Низкая',  pr: 1.1,  prMin: 0.85, aa: false, grass: 3000,  terr: 150, bushes: 350, sh: 0 },
  mid:  { name: 'Средняя', pr: 1.6,  prMin: 1.15, aa: false, grass: 6000,  terr: 200, bushes: 550, sh: 1024 },
  high: { name: 'Высокая', pr: 2.2,  prMin: 1.5,  aa: false, grass: 12000, terr: 256, bushes: 800, sh: 2048 },
};

/* ---------------- настройки ---------------- */
const ROBOTS_ON = false;   // роботы временно скрыты: код на месте, в меню и боях не используются
const DEF = { gmode: 'range', teamN: 6, nH: 18, nR: 6, scen: 'def', role: 'rifle', dynres: true, sharp: true, fxaa: false, aiVeh: true, side: 'h', vibro: true, assist: true, rifle: 0, weather: 'clear', wind: 'moderate', mode: 'train', tracers: true, bcam: false, sound: true, mortars: true, foe: 'bot', dmgE: 5, dmgF: 5, sens: 1, sensS: 1, gyro: 'off', gyroS: 1, gyroInv: false, vol: 0.85, voc: 0.8, fov: 65, labels: true, shake: true, fps: false, cap30: false, quality: IS_TOUCH ? 'mid' : 'high', scopes: {} };
let S = Object.assign({}, DEF);
try { const raw = localStorage.getItem('stepSniper'); if (raw) S = Object.assign({}, DEF, JSON.parse(raw)); } catch (e) { /* нет хранилища */ }
if (!(S.rifle >= 0 && S.rifle < RIFLES.length)) S.rifle = 0;
if (!ROBOTS_ON && S.foe !== 'man') { S.foe = 'man'; if ((S.nR || 6) <= 8) S.nR = Math.max(S.nR || 6, Math.round((S.nH || 18) * 1.4)); }
const HOOK = {};
const SHAKE = { a: 0 };
const HM = { t: 0, kind: '' };
let fireHeld = false;
// подавление: когда пули свистят рядом — звук глохнет, руки дрожат, края темнеют, стучит сердце
const SUP = { v: 0, hb: 0 };
function suppress(a) { SUP.v = Math.min(1.6, SUP.v + a); SHAKE.a += a * 0.012; }
function updateSuppression(dt) {
  SUP.v = Math.max(0, SUP.v - dt * 0.22);
  if (MUFF && AC) MUFF.frequency.setTargetAtTime(20000 - Math.min(1, SUP.v) * 17800, AC.currentTime, 0.12);
  if (AC && S.sound && SUP.v > 0.55) { SUP.hb -= dt; if (SUP.hb <= 0) { SUP.hb = 0.95 - Math.min(0.35, SUP.v * 0.25); const t = AC.currentTime; tone(t, 52, 0.12, 0.35 * Math.min(1, SUP.v), 'sine', 38); tone(t + 0.16, 48, 0.1, 0.22 * Math.min(1, SUP.v), 'sine', 36); } }
}
// гильзы: латунь вылетает вправо, падает и звякает
const CAS = { list: [], pool: [] };
function ejectCasing() {
  if (!flash || AIM.mode === 'bino' || (AIM.mode === 'scope' && !curScope().iron)) return;
  let c = CAS.pool.pop();
  if (!c) { if (CAS.list.length > 40) c = CAS.list.shift(); else { const g = new THREE.CylinderGeometry(0.005, 0.005, 0.028, 6); g.rotateZ(Math.PI / 2); c = { m: new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xc9a33a, emissive: 0x2a1e06 })) }; scene.add(c.m); } }
  rifleHolder.updateMatrixWorld(true); flash.getWorldPosition(c.m.position);
  const q = camera.quaternion, right = new V3(1, 0, 0).applyQuaternion(q), up = new V3(0, 1, 0).applyQuaternion(q), fw = new V3(0, 0, -1).applyQuaternion(q);
  c.m.position.addScaledVector(fw, -0.45).addScaledVector(right, 0.04).addScaledVector(up, 0.02);
  c.v = right.multiplyScalar(1.8 + Math.random() * 1.2).addScaledVector(up, 1.4 + Math.random()).addScaledVector(fw, -0.3);
  c.s = new V3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30); c.t = 0; c.b = 0; c.m.visible = true; CAS.list.push(c);
}
function updateCasings(dt) {
  for (let i = CAS.list.length - 1; i >= 0; i--) {
    const c = CAS.list[i]; c.t += dt; c.v.y -= 9.8 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += c.s.x * dt; c.m.rotation.y += c.s.y * dt; c.m.rotation.z += c.s.z * dt;
    const gy = terrainH(c.m.position.x, c.m.position.z) + 0.01;
    if (c.m.position.y < gy) { c.m.position.y = gy; if (c.b < 2 && c.v.y < -1) { c.v.y = -c.v.y * 0.3; c.v.x *= 0.4; c.v.z *= 0.4; c.s.multiplyScalar(0.5); c.b++; } else { c.v.set(0, 0, 0); c.s.set(0, 0, 0); } }
    if (c.t > 4) { c.m.visible = false; CAS.list.splice(i, 1); CAS.pool.push(c); }
  }
}
// дым из ствола после длинной очереди
const BRL = { n: 0, last: -9, acc: 0 };
function updateBarrelSmoke(dt) {
  if (simT - BRL.last > 0.5 && BRL.n < 6) BRL.n = 0;
  if (BRL.n >= 6 && simT - BRL.last < 1.8 && simT - BRL.last > 0.15 && (BRL.acc += dt) > 0.11) {
    BRL.acc = 0; rifleHolder.updateMatrixWorld(true); const p = new V3(); flash.getWorldPosition(p);
    fxPuff(p, 0xd8d4cc, 0.05, 0.4, 1.1, new V3((Math.random() - 0.5) * 0.15, 0.45, (Math.random() - 0.5) * 0.15), 0.3 * (1 - (simT - BRL.last) / 1.8));
  } else if (simT - BRL.last > 1.8) BRL.n = 0;
}
let PUNCH = 0;
const LASER = { on: false, line: null, dot: null, d: 60, f: 0 };
function save() { try { localStorage.setItem('stepSniper', JSON.stringify(S.weather === 'cyc' && typeof DN !== 'undefined' ? Object.assign({}, S, { weather: DN.base }) : S)); } catch (e) { /* ignore */ } }
const Q = QUALITY[S.quality] || QUALITY.mid;
MAPM = S.gmode === 'battle' ? 'battle' : 'range';

const TUR = {};   // состояние барабанов на каждую винтовку
RIFLES.forEach((r) => { TUR[r.id] = { e: 0, w: 0, drum: 1, zoom: null, ammo: r.mag, reserve: null, mags: null }; });
const curRifle = () => RIFLES[S.rifle];
const AUTO_SC = ['reddot', 'holosight', 'acog', 'lpvo', 'pso'];
const scopeOf = (rf) => (rf.type === 'sniper' ? SCOPES[S.scopes[rf.id] || rf.scope] : rf.type === 'auto' && !rf.mounted && rf.org !== 'BOT' && AUTO_SC.indexOf(S.scopes[rf.id]) >= 0 ? SCOPES[S.scopes[rf.id]] : SCOPES[rf.scope]) || SCOPES[rf.scope];
const curScope = () => scopeOf(curRifle());
const curTur = () => TUR[curRifle().id];
function elevRad() { const sc = curScope(), st = curTur(); if (sc.rocket) return 0; return sc.unit === 'thou' ? stdElev(curRifle(), st.drum * 100) : st.e * sc.click * UNIT[sc.unit]; }
function windRad() { const sc = curScope(), st = curTur(); return st.w * sc.click * UNIT[sc.unit]; }

/* ---------------- условия ---------------- */
const COND = { t: 20, p: 745, h: 40, rho: 1.2, snd: 343 };
const WIND = { base: 4, dir: 1.3, gust: 0.3, vr: 0.28 };
function applyConditions() {
  const w = WEATHER[S.weather];
  COND.t = w.t + Math.round(gauss() * 1.5); COND.p = w.p + Math.round(gauss() * 3); COND.h = clamp(w.h + Math.round(gauss() * 4), 5, 100);
  COND.rho = airDensity(COND.t, COND.p, COND.h);
  COND.snd = 331.3 * Math.sqrt(1 + COND.t / 273.15);
}
function newWind() {
  const b = WINDS[S.wind].base;
  WIND.base = lerp(b[0], b[1], Math.random());
  WIND.dir = Math.random() * TAU;
  WIND.gust = S.wind === 'calm' ? 0.6 : 0.22 + Math.random() * 0.15;
}
const mvNow = (rf) => rf.mv + (COND.t - 15) * 0.9;   // термочувствительность пороха
const _w = [0, 0, 0, 0];
// ветер в точке (z — по дальности), ang — куда дует (0 — от стрелка к мишеням, по часовой)
function windAt(z, t) {
  const g = (vnoise(t * 0.2 - z * 0.0015, 7.3) - 0.5) * 2;
  const d = (vnoise(t * 0.06 - z * 0.0008, 19.1) - 0.5) * 2;
  const sp = Math.max(0, WIND.base * (1 + g * WIND.gust * 1.6));
  const ang = WIND.dir + d * WIND.vr;
  _w[0] = Math.sin(ang) * sp; _w[1] = -Math.cos(ang) * sp; _w[2] = sp; _w[3] = ang;
  return _w;
}

/* ---------------- рендер ---------------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: Q.aa && S.sharp === false && !S.fxaa, powerPreference: 'high-performance', stencil: false });
} catch (e) { showErr('WebGL недоступен в этом браузере. Откройте игру в Chrome.'); return; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
// цветокоррекция прямо в шейдерах материалов (без лишнего полноэкранного прохода):
// мягкое «плечо» для пересвета, кислотная зелень уходит в оливу и хаки, лёгкий контраст в полутонах, тёплые света и холодные тени
// дымка у земли: туман гуще в низинах и у поверхности, вершины холмов и небо — чище
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float fogDepth; varying float fogH;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n fogDepth = - mvPosition.z; fogH = dot(viewMatrix[1].xyz, mvPosition.xyz);\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying float fogDepth; varying float fogH;\n #ifdef FOG_EXP2\n  uniform float fogDensity;\n #else\n  uniform float fogNear; uniform float fogFar;\n #endif\n#endif';
THREE.ShaderChunk.fog_fragment = '#ifdef USE_FOG\n #ifdef FOG_EXP2\n  float fdz = fogDensity * (1.0 + 0.55 * exp(-max(fogH + 3.0, 0.0) / 40.0));\n  float fogFactor = 1.0 - exp( - fdz * fdz * fogDepth * fogDepth );\n #else\n  float fogFactor = smoothstep( fogNear, fogFar, fogDepth );\n #endif\n gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif';
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) {\n' +
  ' color *= toneMappingExposure;\n' +
  ' float gx = clamp((color.g - max(color.r, color.b)) * 3.0, 0.0, 1.0);\n' +
  ' color.r = mix(color.r, color.g, gx * 0.2); color.b *= 1.0 - gx * 0.12;\n' +
  ' float l = dot(color, vec3(0.2126, 0.7152, 0.0722));\n' +
  ' color = mix(vec3(l), color, 0.84);\n' +
  ' float m = max(color.r, max(color.g, color.b));\n' +
  ' if (m > 0.66) color *= (0.66 + 0.34 * (1.0 - exp(-(m - 0.66) / 0.34))) / m;\n' +
  ' vec3 s = color * color * (3.0 - 2.0 * color);\n' +
  ' color = mix(color, s, 0.24 * smoothstep(0.05, 0.28, l));\n' +
  ' color += vec3(0.022, 0.008, -0.018) * smoothstep(0.3, 0.8, l) + vec3(-0.006, 0.0, 0.01) * smoothstep(0.0, 0.08, l) * (1.0 - smoothstep(0.1, 0.3, l));\n' +
  ' return max(color, 0.0);\n}');
renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1;
if (Q.sh) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = Q.sh > 1024 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; }
// без логарифмического буфера глубины (он отключал раннее отсечение пикселей на мобильных GPU):
// мир — с ближней плоскостью 0,2 м, оружие в руках — отдельным проходом со своей глубиной
const CAM_NEAR = 0.2, VML = 1;
// повышение резкости (контрастно-адаптивное, как CAS): кадр рисуется в текстуру, затем подчёркиваются края
const POST = { on: S.sharp !== false || !!S.fxaa, rt: null, scene: null, cam: null, mat: null };
{
  POST.rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false, generateMipmaps: false });
  POST.mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: POST.rt.texture }, px: { value: new THREE.Vector2(1 / 4, 1 / 4) }, k: { value: 0.18 }, aa: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D t; uniform vec2 px; uniform float k; uniform float aa; varying vec2 vUv;' +
      'void main(){ vec3 c = texture2D(t, vUv).rgb;' +
      ' vec3 n = texture2D(t, vUv + vec2(0.0, px.y)).rgb, s = texture2D(t, vUv - vec2(0.0, px.y)).rgb, e = texture2D(t, vUv + vec2(px.x, 0.0)).rgb, w = texture2D(t, vUv - vec2(px.x, 0.0)).rgb;' +
      ' vec3 o = c;' +
      // FXAA (упрощённый, «консольный»): сглаживает лесенки по направлению края
      ' if (aa > 0.5) { vec3 L = vec3(0.299, 0.587, 0.114);' +
      '  float lNW = dot(texture2D(t, vUv + vec2(-px.x, px.y)).rgb, L), lNE = dot(texture2D(t, vUv + px).rgb, L), lSW = dot(texture2D(t, vUv - px).rgb, L), lSE = dot(texture2D(t, vUv + vec2(px.x, -px.y)).rgb, L), lM = dot(c, L);' +
      '  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));' +
      '  if (lMax - lMin > max(0.04, lMax * 0.12)) {' +
      '   vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));' +
      '   float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0); float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);' +
      '   dir = clamp(dir * rcp, -8.0, 8.0) * px;' +
      '   vec3 a = 0.5 * (texture2D(t, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(t, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);' +
      '   vec3 b = a * 0.5 + 0.25 * (texture2D(t, vUv - dir * 0.5).rgb + texture2D(t, vUv + dir * 0.5).rgb);' +
      '   float lb = dot(b, L); o = (lb < lMin || lb > lMax) ? a : b; } }' +
      ' if (k > 0.0) { vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));' +
      '  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));' +
      '  vec3 wg = -amp * k; vec3 sh = (c + (n + s + e + w) * wg) / (1.0 + 4.0 * wg); o += sh - c; }' +
      ' gl_FragColor = vec4(clamp(o, 0.0, 1.0), 1.0); }',
  });
  POST.scene = new THREE.Scene(); POST.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), POST.mat); q.frustumCulled = false; POST.scene.add(q);
}
function setRes(pr) {
  renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false);
  { const v = renderer.getDrawingBufferSize(new THREE.Vector2()); POST.rt.setSize(v.x, v.y); POST.mat.uniforms.px.value.set(1 / v.x, 1 / v.y); }
}
const DR = { base: Math.min(window.devicePixelRatio || 1, Q.pr), pr: Math.min(window.devicePixelRatio || 1, Q.pr), acc: 0, n: 0, t: 0, frame: 0 };
DR.min = Math.min(DR.base, Q.prMin || 1);
setRes(DR.pr);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, CAM_NEAR, 12000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const camB = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.15, 12000);
scene.fog = new THREE.FogExp2(0xc8d5dd, 0.0002);

const hemi = new THREE.HemisphereLight(0xd6e6ff, 0x4d5c2c, 0.75); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 1.0); sun.position.set(-0.45, 0.75, 0.55); scene.add(sun); scene.add(sun.target);
const SUN_DIR = new V3(-0.45, 0.5, 0.55).normalize();
if (Q.sh) {
  sun.castShadow = true; sun.shadow.mapSize.set(Q.sh, Q.sh);
  const sc = sun.shadow.camera; sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48; sc.near = 10; sc.far = 500;
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
}

// небо
const skyU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: SUN_DIR }, sunI: { value: 1 }, night: { value: 0 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
  fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform float sunI; uniform float night; varying vec3 vD;' +
    'float hs(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }' +
    'void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);' +
    ' vec3 c = mix(hor, top, 1.0 - exp(-h * 3.6));' +                                   // зенит насыщенный, к горизонту — светлая дымка
    ' c = mix(c, hor * 1.05, exp(-h * 30.0) * 0.55);' +
    ' if (d.y < 0.0) c = mix(hor * 0.95, hor * 0.78, smoothstep(0.0, -0.25, d.y));' +
    ' float s = max(dot(d, sunDir), 0.0);' +
    ' if (night > 0.5) { c += vec3(0.9,0.93,1.0) * (pow(s, 2000.0) * 2.5 + pow(s, 60.0) * 0.08); vec3 q = floor(d * 420.0); float st = step(0.996, hs(q)) * smoothstep(0.02, 0.25, d.y); c += vec3(st * 0.8); }' +
    ' else { float hz = 1.0 - smoothstep(0.0, 0.5, h);' +                                // у горизонта свет рассеивается шире и теплее
    '  c += vec3(1.0,0.94,0.82) * (pow(s, 1400.0) * 5.0 + pow(s, 180.0) * 0.32 + pow(s, 14.0) * 0.17) * sunI;' +
    '  c += vec3(1.0,0.82,0.6) * pow(s, 3.0) * 0.12 * hz * sunI; }' +
    ' c += (hs(d * 1013.0) - 0.5) / 210.0;' +                                            // дизеринг: без полос на градиенте
    ' gl_FragColor = vec4(c, 1.0); }',
}));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

/* процедурные детали материалов: камуфляж, кожа, металл, дерево, штукатурка, доски, шифер.
   Номер материала (атрибут aMat) задаётся при склейке геометрии; узор считается в шейдере
   по координатам модели — без загрузки картинок. */
const MAT_GLSL = [
  'float mh31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
  'float mvn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);',
  ' return mix(mix(mix(mh31(i), mh31(i + vec3(1,0,0)), f.x), mix(mh31(i + vec3(0,1,0)), mh31(i + vec3(1,1,0)), f.x), f.y),',
  '  mix(mix(mh31(i + vec3(0,0,1)), mh31(i + vec3(1,0,1)), f.x), mix(mh31(i + vec3(0,1,1)), mh31(i + vec3(1,1,1)), f.x), f.y), f.z); }',
  // доски/листы: координата поперёк волокон в плоскости грани
  'vec2 mplane(vec3 p, vec3 n){ vec3 a = abs(n); if (a.y > 0.7) return vec2(p.x, p.z); vec3 u = normalize(vec3(-n.z, 0.0, n.x)); return vec2(dot(p, u), p.y); }',
  'vec3 matDetail(vec3 c, vec3 p, vec3 n, float m, float d){',
  ' float fine = 1.0 - smoothstep(18.0, 70.0, d);',
  ' int id = int(m + 0.5);',
  ' if (id == 1) {',                                   // ткань формы: камуфляж «лес» + фактура
  '  float t = mvn(p * 7.0) * 0.65 + mvn(p * 17.0 + 3.1) * 0.35;',
  '  c *= mix(vec3(1.0), vec3(0.58, 0.55, 0.45), smoothstep(0.58, 0.63, t));',
  '  c *= mix(vec3(1.0), vec3(1.22, 1.2, 1.02), smoothstep(0.36, 0.31, t));',
  '  c *= 1.0 + (mvn(p * 140.0) - 0.5) * 0.16 * fine;',
  ' } else if (id == 2) {',                            // кожа
  '  c *= 0.94 + 0.1 * mvn(p * 45.0); c.r *= 1.0 + 0.06 * mvn(p * 13.0 + 7.0);',
  ' } else if (id == 3) {',                            // воронёный металл: шлифовка, потёртости
  '  c *= 0.86 + 0.26 * mvn(p * vec3(260.0, 260.0, 18.0)) * fine + 0.1 * (1.0 - fine);',
  '  c += vec3(0.05, 0.05, 0.048) * smoothstep(0.8, 0.95, mvn(p * 55.0)) * fine;',
  ' } else if (id == 4) {',                            // дерево оружия: волокна вдоль ствола
  '  float g = fract(length(p.xy) * 90.0 + mvn(p * vec3(14.0, 14.0, 2.5)) * 2.5);',
  '  c *= 0.82 + 0.3 * smoothstep(0.0, 0.6, g) * (0.6 + 0.4 * fine);',
  ' } else if (id == 5) {',                            // кордура, подсумки
  '  c *= 0.9 + 0.16 * mvn(p * 32.0); c *= 1.0 + (mvn(p * 190.0) - 0.5) * 0.18 * fine;',
  ' } else if (id == 6) {',                            // штукатурка: пятна, потёки, местами голый кирпич
  '  c *= 0.86 + 0.16 * mvn(p * 1.3) + 0.06 * mvn(p * 14.0) * fine;',
  '  c *= 1.0 - 0.14 * smoothstep(0.55, 0.9, mvn(vec3(p.x * 2.2, p.y * 0.35, p.z * 2.2)));',
  '  float hole = smoothstep(0.7, 0.74, mvn(p * 0.8 + 11.0));',
  '  if (hole > 0.0) { vec2 q = mplane(p, n); float row = floor(q.y / 0.075); float bx = fract((q.x + mod(row, 2.0) * 0.125) / 0.25), by = fract(q.y / 0.075);',
  '   float mort = step(0.06, bx) * step(0.12, by); vec3 br = mix(vec3(0.62, 0.6, 0.55), vec3(0.55, 0.27, 0.19) * (0.8 + 0.4 * mh31(vec3(floor((q.x + mod(row, 2.0) * 0.125) / 0.25), row, 1.0))), mort);',
  '   c = mix(c, br, hole); }',
  ' } else if (id == 7 || id == 8) {',                 // доски (7 — вертикальные, 8 — горизонтальные)
  '  vec2 q = mplane(p, n); float s = id == 7 ? q.x : q.y, along = id == 7 ? q.y : q.x;',
  '  float b = floor(s / 0.16), f = fract(s / 0.16);',
  '  c *= 0.8 + 0.3 * mh31(vec3(b, 3.0, 7.0));',
  '  c *= 0.85 + 0.2 * mvn(vec3(s * 60.0, along * 3.0, b));',
  '  c *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.06, f)) * fine;',
  ' } else if (id == 9) {',                            // шифер/профлист: волна, ржавчина и лишайник
  '  vec2 q = mplane(p, n); c *= 0.86 + 0.14 * sin(q.x * 52.0) * fine;',
  '  float r = smoothstep(0.55, 0.85, mvn(p * 1.6)); c = mix(c, c * vec3(1.15, 0.85, 0.65), r * 0.6);',
  '  c *= 0.9 + 0.12 * mvn(p * 9.0);',
  ' } else if (id == 10) {',                           // камень, бетон, фундамент
  '  c *= 0.78 + 0.3 * mvn(p * 4.0) * (0.7 + 0.3 * mvn(p * 31.0));',
  ' } else if (id == 11) {',                           // крашеный металл/пластик: крапинки и сколы
  '  c *= 0.9 + 0.14 * mvn(p * 26.0); c = mix(c, c * 0.55, smoothstep(0.82, 0.9, mvn(p * 70.0)) * fine);',
  ' } else if (id == 12) {',                           // броня: сварные листы, болты, сколы краски, грязь снизу, пыль сверху, потёки
  '  vec2 q = mplane(p, n); vec2 cl = vec2(1.15, 0.62);',
  '  vec2 f = fract(q / cl), e = min(f, 1.0 - f) * cl; float seam = 1.0 - smoothstep(0.0, 0.018, min(e.x, e.y));',
  '  c *= 1.0 - 0.32 * seam * fine;',
  '  vec2 bq = fract(q / 0.16); float onSeam = step(min(e.x, e.y), 0.06) * step(0.03, min(e.x, e.y));',
  '  float bolt = onSeam * (1.0 - smoothstep(0.12, 0.22, length(bq - 0.5)));',
  '  c *= 1.0 + 0.28 * bolt * fine;',
  '  c *= 0.9 + 0.12 * mvn(p * 2.3) + 0.06 * mvn(p * 19.0) * fine;',
  '  float streak = mvn(vec3(p.x * 9.0 + p.z * 9.0, p.y * 0.7, p.z * 3.0)); c *= 1.0 - 0.12 * smoothstep(0.55, 0.8, streak) * (1.0 - abs(n.y));',
  '  float chip = smoothstep(0.84, 0.9, mvn(p * 21.0)) * smoothstep(0.55, 0.75, mvn(p * 1.7 + 9.0)) * fine; c = mix(c, vec3(0.2, 0.19, 0.17), chip * 0.6);',
  '  float mud = (1.0 - smoothstep(0.35, 1.15, p.y + (mvn(p * 3.0) - 0.5) * 0.5)); c = mix(c, vec3(0.3, 0.25, 0.18) * (0.85 + 0.3 * mvn(p * 11.0)), mud * 0.7);',
  '  c = mix(c, vec3(0.52, 0.48, 0.4), smoothstep(0.7, 0.95, n.y) * 0.28 * mvn(p * 4.0 + 5.0));',
  ' } else {',                                         // остальное: крупные пятна, чтобы не было «пластика»
  '  c *= 0.93 + 0.13 * mvn(p * 1.9);',
  ' }',
  ' return c; }',
].join('\n');
function matPatch(mat) {
  if (mat.userData.matPatched) return mat; mat.userData.matPatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.vertexShader = 'attribute float aMat;\nvarying vec3 vOP; varying vec3 vON; varying float vMat; varying float vMD;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOP = position; vON = normal; vMat = aMat;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n vMD = -mvPosition.z;');
    sh.fragmentShader = 'varying vec3 vOP; varying vec3 vON; varying float vMat; varying float vMD;\n' + MAT_GLSL + '\n' +
      sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = matDetail(diffuseColor.rgb, vOP, vON, vMat, vMD);');
  };
  mat.customProgramCacheKey = () => 'matPatch';
  mat.needsUpdate = true;
  return mat;
}
/* текстуры, нарисованные в canvas */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); return t; }
const glowTex = canvasTex(64, 64, (c, w) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, w); });
const puffTex = canvasTex(64, 64, (c) => {
  for (let i = 0; i < 14; i++) { const x = 32 + gauss() * 7, y = 32 + gauss() * 7, r = 8 + Math.random() * 12; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }
});
const cloudTex = canvasTex(256, 128, (c) => {
  // кучевое облако: плоское серое дно, светлые клубящиеся верхушки
  const pf = [];
  for (let i = 0; i < 48; i++) { const x = 128 + gauss() * 46, r = 13 + Math.random() * 25, y = 76 + Math.abs(gauss()) * -14 + (Math.abs(x - 128) / 128) * 16; pf.push([x, Math.min(y, 92 - r * 0.4), r]); }
  for (const [x, y, r] of pf) { const g = c.createRadialGradient(x, y + r * 0.3, 0, x, y + r * 0.3, r); g.addColorStop(0, 'rgba(160,170,185,.42)'); g.addColorStop(1, 'rgba(160,170,185,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 128); }
  for (const [x, y, r] of pf) { const g = c.createRadialGradient(x - r * 0.12, y - r * 0.2, 0, x - r * 0.12, y - r * 0.2, r * 0.8); g.addColorStop(0, 'rgba(255,255,255,.62)'); g.addColorStop(0.6, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 128); }
});
const groundTex = canvasTex(128, 128, (c) => {
  const im = c.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const n = 0.55 * vnoise(x / 6, y / 6) + 0.3 * vnoise(x / 2.3 + 9, y / 2.3) + 0.15 * Math.random();
    const v = 180 + n * 75; const i = (y * 128 + x) * 4;
    im.data[i] = v; im.data[i + 1] = v; im.data[i + 2] = v * 0.95; im.data[i + 3] = 255;
  }
  c.putImageData(im, 0, 0);
});
groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
const MAXANI = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);
groundTex.anisotropy = MAXANI;
// мелкая деталь грунта под ногами (~1 м на плитку): комочки, камешки, сухие травинки — вблизи земля не «мылится»
const detailTex = canvasTex(256, 256, (c) => {
  const im = c.createImageData(256, 256), d = im.data;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const n = 0.45 * vnoise(x / 9, y / 9) + 0.35 * vnoise(x / 3.1 + 5, y / 3.1 + 2) + 0.2 * Math.random();
    const v = 70 + n * 115, i = (y * 256 + x) * 4; d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  c.putImageData(im, 0, 0);
  for (let k = 0; k < 900; k++) { const x = Math.random() * 256, y = Math.random() * 256, r = 0.6 + Math.random() * 1.8, v = Math.random() < 0.5 ? 40 + Math.random() * 40 : 170 + Math.random() * 60; c.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill(); }
  c.strokeStyle = 'rgba(200,200,200,.5)'; c.lineWidth = 0.7;
  for (let k = 0; k < 260; k++) { const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 6.283, L = 3 + Math.random() * 7; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); c.stroke(); }
});
detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping; detailTex.anisotropy = MAXANI;

/* ---------------- земля ---------------- */
const BRG = { x0: -760, x1: 760, z0: -2350, z1: 600 };   // область детальной сетки карты боя
function colorAt(x, z, h, out, sl) {
  // степь: олива и хаки, сухие проплешины соломенного цвета, мелкая пятнистость
  const lush = fbm(x * 0.002 + 3, z * 0.002), dry = smooth(0.52, 0.8, fbm(x * 0.012 + 40, z * 0.012));
  let r = lerp(0.31, 0.44, lush), g = lerp(0.4, 0.5, lush), b = lerp(0.17, 0.21, lush);
  r = lerp(r, 0.67, dry * 0.62); g = lerp(g, 0.61, dry * 0.62); b = lerp(b, 0.38, dry * 0.62);
  const mo = (vnoise(x * 0.045 + 7, z * 0.045) - 0.5) * 0.16;
  r *= 1 + mo; g *= 1 + mo * 0.85; b *= 1 + mo * 0.6;
  if (MAPM === 'battle') {
    const d = Math.abs(z - riverZ(x)); const mud = 1 - smooth(10, 30, d);
    r = lerp(r, 0.36, mud); g = lerp(g, 0.32, mud); b = lerp(b, 0.24, mud);
    for (const f of FORESTS) { const k = 1 - smooth(f.r * 0.6, f.r * 1.05, Math.hypot(x - f.x, z - f.z)); if (k > 0) { r = lerp(r, 0.22, k * 0.6); g = lerp(g, 0.27, k * 0.6); b = lerp(b, 0.12, k * 0.6); } }
    const top = smooth(25, 36, h); r = lerp(r, 0.52, top * 0.35); g = lerp(g, 0.51, top * 0.35); b = lerp(b, 0.3, top * 0.35);
  } else {
    const ridge = smooth(10, 60, h - clamp(-z, 0, 1800) * 0.006);
    r = lerp(r, 0.44, ridge * 0.4); g = lerp(g, 0.47, ridge * 0.4); b = lerp(b, 0.3, ridge * 0.4);
  }
  // крутые склоны, берега и брустверы — голая глина
  const k = smooth(0.22, 0.75, sl || 0) * 0.65;
  r = lerp(r, 0.47, k); g = lerp(g, 0.39, k); b = lerp(b, 0.28, k);
  out[0] = r; out[1] = g; out[2] = b;
}
// грунт: та же текстура в двух масштабах — без заметного повтора плитки
function groundMat() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.dtl = { value: detailTex };
    sh.fragmentShader = 'uniform sampler2D dtl;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      '#ifdef USE_MAP\n vec4 texelColor = texture2D( map, vUv );\n vec4 tex2 = texture2D( map, vUv * 0.113 + 0.37 );\n texelColor.rgb *= 0.47 + 0.62 * tex2.rgb;\n' +
      ' float gdd = 1.0 / gl_FragCoord.w; float gdk = 1.0 - smoothstep(10.0, 45.0, gdd);\n' +
      ' if (gdk > 0.0) texelColor.rgb *= mix(1.0, 0.7 + 0.6 * texture2D( dtl, vUv * 4.7 ).r, gdk);\n diffuseColor *= texelColor;\n#endif');
  };
  return m;
}
function gridMesh(xs, zs, skip) {
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), c3 = [0, 0, 0];
  let k = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j], h = terrainH(x, z);
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; uv[k * 2] = x / 5; uv[k * 2 + 1] = z / 5; k++;
  }
  k = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let sx, sz;
    if (i > 0 && j > 0 && i < nx - 1 && j < nz - 1) {
      sx = (pos[(j * nx + i + 1) * 3 + 1] - pos[(j * nx + i - 1) * 3 + 1]) / (xs[i + 1] - xs[i - 1]);
      sz = (pos[((j + 1) * nx + i) * 3 + 1] - pos[((j - 1) * nx + i) * 3 + 1]) / (zs[j + 1] - zs[j - 1]);
    } else {   // края кусков сетки: считаем по самому рельефу, чтобы соседние куски совпали по цвету
      const d = Math.max(1, (i < nx - 1 ? xs[i + 1] - xs[i] : xs[i] - xs[i - 1]));
      sx = (terrainH(xs[i] + d, zs[j]) - terrainH(xs[i] - d, zs[j])) / (2 * d); sz = (terrainH(xs[i], zs[j] + d) - terrainH(xs[i], zs[j] - d)) / (2 * d);
    }
    colorAt(xs[i], zs[j], pos[k * 3 + 1], c3, Math.hypot(sx, sz)); col[k * 3] = c3[0]; col[k * 3 + 1] = c3[1]; col[k * 3 + 2] = c3[2]; k++;
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (skip && skip((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2)) continue;
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, GROUND_M || (GROUND_M = groundMat()));
  m.receiveShadow = !!Q.sh; scene.add(m); m.userData.nx = nx;
  return m;
}
let GROUND_M = null;
const TCH = { step: 0, xs: null, zs: null, ci: [], cj: [], m: [] };   // куски сетки земли — чтобы вырезать в них окопы
if (MAPM === 'battle') {
  const step = Q.terr >= 256 ? 7 : Q.terr >= 200 ? 9 : 12;
  const xs = [], zs = [];
  for (let x = BRG.x0; x <= BRG.x1 + 0.1; x += step) xs.push(x);
  for (let z = BRG.z0; z <= BRG.z1 + 0.1; z += step) zs.push(z);
  const CX = 6, CZ = 12;
  TCH.step = step; TCH.xs = xs; TCH.zs = zs;
  for (let a = 0; a <= CX; a++) TCH.ci.push(Math.floor(a * (xs.length - 1) / CX));
  for (let c = 0; c <= CZ; c++) TCH.cj.push(Math.floor(c * (zs.length - 1) / CZ));
  for (let a = 0; a < CX; a++) for (let c = 0; c < CZ; c++) {
    const i0 = Math.floor(a * (xs.length - 1) / CX), i1 = Math.floor((a + 1) * (xs.length - 1) / CX), j0 = Math.floor(c * (zs.length - 1) / CZ), j1 = Math.floor((c + 1) * (zs.length - 1) / CZ);
    const m = gridMesh(xs.slice(i0, i1 + 1), zs.slice(j0, j1 + 1), null); m.geometry.computeBoundingSphere(); TCH.m[a * CZ + c] = m;
  }
  const N = 120, wx = [], wz = [];
  for (let i = 0; i <= N; i++) { const u = i / N * 2 - 1; wx.push(Math.sign(u) * Math.pow(Math.abs(u), 1.7) * 6000); wz.push(Math.sign(u) * Math.pow(Math.abs(u), 1.7) * 6000 - 800); }
  gridMesh(wx, wz, (x, z) => x > BRG.x0 + 40 && x < BRG.x1 - 40 && z > BRG.z0 + 40 && z < BRG.z1 - 40);
  // река
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3200, 420), new THREE.MeshLambertMaterial({ color: 0x3e5d6a, transparent: true, opacity: 0.88 }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -1.25, -760); scene.add(water);
}
/* ---------------- окопы: вырез в сетке земли, стенки, дно, бруствер ---------------- */
const PITM = { cells: new Map(), patch: null, mat: null, meshes: [] };
const pitTex = canvasTex(128, 128, (c) => {
  c.fillStyle = '#b9b0a2'; c.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1500; i++) { const v = Math.random(); c.fillStyle = v < 0.55 ? 'rgba(40,26,14,' + (0.06 + Math.random() * 0.16) + ')' : 'rgba(255,240,215,' + (0.05 + Math.random() * 0.14) + ')'; const r = 1 + Math.random() * 4; c.fillRect(Math.random() * 128, Math.random() * 128, r, r * (0.4 + Math.random() * 0.6)); }
  for (let i = 0; i < 26; i++) { c.fillStyle = 'rgba(225,214,196,.5)'; c.beginPath(); c.arc(Math.random() * 128, Math.random() * 128, 0.8 + Math.random() * 1.6, 0, 7); c.fill(); }
  c.strokeStyle = 'rgba(35,22,12,.28)'; for (let i = 0; i < 22; i++) { c.beginPath(); let x = Math.random() * 128, y = Math.random() * 128; c.moveTo(x, y); for (let k = 0; k < 3; k++) { x += Math.random() * 18 - 9; y += Math.random() * 14; c.lineTo(x, y); } c.stroke(); }
});
pitTex.wrapS = pitTex.wrapT = THREE.RepeatWrapping;
const pitOut = (p, m) => { const c = 0.16, L = p.hl + m, W = p.hw + m; return [[-L + c, -W], [L - c, -W], [L, -W + c], [L, W - c], [L - c, W], [-L + c, W], [-L, W - c], [-L, -W + c]]; };   // контур со срезанными углами
const pitW = (p, q) => [p.x + p.ux * q[0] + p.nx * q[1], p.z + p.uz * q[0] + p.nz * q[1]];
const pitDist = (p, x, z) => { pitLoc(p, x, z, _pl); return Math.hypot(Math.max(0, Math.abs(_pl[0]) - p.hl), Math.max(0, Math.abs(_pl[1]) - p.hw)); };
// клетка крупной сетки → её мелкая разбивка: у окопа высота точная, к краям клетки сходится с соседями
function pitCell(i, j) {
  let a = 0, c = 0; while (TCH.ci[a + 1] <= i) a++; while (TCH.cj[c + 1] <= j) c++;
  const m = TCH.m[a * (TCH.cj.length - 1) + c]; if (!m) return null;
  const G = m.geometry, nx = m.userData.nx, li = i - TCH.ci[a], lj = j - TCH.cj[c], V = [lj * nx + li, lj * nx + li + 1, (lj + 1) * nx + li, (lj + 1) * nx + li + 1];
  const Ap = G.attributes.position.array, An = G.attributes.normal.array, Ac = G.attributes.color.array, key = j * 4096 + i;
  let C = PITM.cells.get(key);
  if (!C) { const o = (lj * (nx - 1) + li) * 6; C = { G, o, save: Array.from(G.index.array.subarray(o, o + 6)) }; PITM.cells.set(key, C); G.index.array.fill(V[0], o, o + 6); G.index.needsUpdate = true; }
  const X = TCH.xs[i], Z = TCH.zs[j], S0 = TCH.step, n = Math.ceil(S0 / 1.2), near = PITS.filter((p) => Math.hypot(p.x - X - S0 / 2, p.z - Z - S0 / 2) < p.hl + 7 + S0);
  const at = (A, k, q, r) => { const w = q + r <= 1 ? [1 - q - r, q, r, 0] : [0, 1 - r, 1 - q, q + r - 1]; return A[V[0] * 3 + k] * w[0] + A[V[1] * 3 + k] * w[1] + A[V[2] * 3 + k] * w[2] + A[V[3] * 3 + k] * w[3]; };
  const vtx = (x, z) => {
    const q = clamp((x - X) / S0, 0, 1), r = clamp((z - Z) / S0, 0, 1); let d = 99; for (const p of near) d = Math.min(d, pitDist(p, x, z));
    const h0 = at(Ap, 1, q, r), w = 1 - smooth(1.3, 5, d);
    return [x, w > 0 ? lerp(h0, terrainG(x, z), w) : h0, z, at(An, 0, q, r), at(An, 1, q, r), at(An, 2, q, r), at(Ac, 0, q, r), at(Ac, 1, q, r), at(Ac, 2, q, r)];
  };
  const out = [], tri = (A, B, D) => {
    let list = [[A, B, D]];
    for (const p of near) {
      const mx = (A[0] + B[0] + D[0]) / 3, mz = (A[2] + B[2] + D[2]) / 3; if (Math.hypot(mx - p.x, mz - p.z) > p.hl + p.hw + 1.6) continue;
      const O = pitOut(p, 0.07), nxt = [];
      for (let poly of list) {   // вычесть выпуклый контур: куски снаружи каждой стороны остаются, остаток внутри выбрасывается
        for (let e = 0; e < O.length && poly.length > 2; e++) {
          const p0 = pitW(p, O[e]), p1 = pitW(p, O[(e + 1) % O.length]), ex = p1[0] - p0[0], ez = p1[1] - p0[1], cs = ex * (p.z - p0[1]) - ez * (p.x - p0[0]);
          const sd = (v) => (ex * (v[2] - p0[1]) - ez * (v[0] - p0[0])) * (cs > 0 ? 1 : -1), inn = [], ot = [];
          for (let k = 0; k < poly.length; k++) { const v = poly[k], w = poly[(k + 1) % poly.length], a1 = sd(v), b1 = sd(w); (a1 >= 0 ? inn : ot).push(v); if (a1 * b1 < 0) { const f = a1 / (a1 - b1), c1 = v.map((q, y) => q + (w[y] - q) * f); inn.push(c1); ot.push(c1); } }
          if (ot.length > 2) nxt.push(ot); poly = inn;
        }
      }
      list = nxt;
    }
    for (const poly of list) for (let k = 1; k < poly.length - 1; k++) out.push(poly[0], poly[k], poly[k + 1]);
  };
  const g = []; for (let b = 0; b <= n; b++) for (let e = 0; e <= n; e++) g.push(vtx(X + S0 * e / n, Z + S0 * b / n));
  for (let b = 0; b < n; b++) for (let e = 0; e < n; e++) { const k = b * (n + 1) + e; tri(g[k], g[k + n + 1], g[k + 1]); tri(g[k + 1], g[k + n + 1], g[k + n + 2]); }
  C.v = out; return C;
}
const pitNoise = (x, z) => vnoise(x * 2.3 + 11, z * 2.3 - 5);
function pitMesh(p) {
  const pos = [], col = [], uv = [], gc = [0, 0, 0];
  const others = PITS.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < q.hl + p.hl + 3), inO = (x, z, m) => others.some((q) => pitIn(q, x, z, m));
  const V = (a, b, c) => { for (const v of [a, b, c]) { pos.push(v[0], v[1], v[2]); col.push(v[3], v[4], v[5]); uv.push(v[6], v[7]); } }, Qd = (a, b, c, d) => { V(a, b, c); V(a, c, d); };
  // контур мелкими отрезками
  const O = pitOut(p, 0), L = [];
  for (let e = 0; e < 8; e++) { const a = O[e], b = O[(e + 1) % 8], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (others.length ? 0.1 : 0.26))); for (let k = 0; k < n; k++) L.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const N = L.length, D = p.D, rows = [[0.05, 0, 0.3, 0.24, 0.15], [-0.16, 0.0, 0.27, 0.2, 0.13], [-0.34, 0.03, 0.46, 0.36, 0.23], [-0.75, 0.05, 0.4, 0.3, 0.19], [-D - 0.02, 0.1, 0.2, 0.15, 0.1]];   // дёрн, чернозём, глина, низ в тени
  let acc = 0; const R = L.map((q, i) => {
    const r = Math.hypot(q[0], q[1]) || 1, w0 = pitW(p, q); const pr = L[(i + N - 1) % N]; acc += Math.hypot(q[0] - pr[0], q[1] - pr[1]);
    return rows.map((s, k) => { const j = k ? (pitNoise(w0[0] + k * 3.1, w0[1]) - 0.5) * 0.09 : 0, f = 1 - (s[1] + j) / r, w = pitW(p, [q[0] * f, q[1] * f]), y = terrainG(w[0], w[1]) + s[0], t = 0.82 + pitNoise(w[0] * 2, w[1] * 2 + k) * 0.36; return [w[0], y, w[1], s[2] * t, s[3] * t, s[4] * t, acc / 0.9, y / 0.9]; });
  });
  for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = L[i], b = L[j], m = pitW(p, [(a[0] + b[0]) / 2 * 1.02, (a[1] + b[1]) / 2 * 1.02]); if (inO(m[0], m[1], -0.17)) continue; for (let k = 0; k < rows.length - 1; k++) Qd(R[i][k], R[j][k], R[j][k + 1], R[i][k + 1]); }
  // дно
  const nl = Math.max(2, Math.round(p.hl * 2 / 0.6)), nw = 3, fl = (e, b) => { const w = pitW(p, [-p.hl + p.hl * 2 * e / nl, -p.hw + p.hw * 2 * b / nw]), t = 0.8 + pitNoise(w[0] * 1.4, w[1] * 1.4) * 0.5, y = terrainG(w[0], w[1]) - D + (pitNoise(w[0] * 2, w[1]) - 0.5) * 0.05; return [w[0], y, w[1], 0.24 * t, 0.185 * t, 0.125 * t, w[0] / 0.9, w[1] / 0.9]; };
  for (let e = 0; e < nl; e++) for (let b = 0; b < nw; b++) Qd(fl(e, b), fl(e, b + 1), fl(e + 1, b + 1), fl(e + 1, b));
  // бруствер: выброшенная земля, к краю сходит на нет и берёт цвет степи
  const prof = [[0, 0.04, 0], [0.16, 0.72, 0], [0.42, 1.0, 0.05], [0.74, 0.62, 0.35], [1.2, -0.12, 1]];
  const Bv = L.map((q) => {
    const r = Math.hypot(q[0] / p.hl, q[1] / p.hw) || 1, ox = Math.abs(q[0]) > p.hl - 0.17 ? Math.sign(q[0]) : 0, oz = Math.abs(q[1]) > p.hw - 0.17 ? Math.sign(q[1]) : 0, ol = Math.hypot(ox, oz) || 1, k0 = q[1] < -p.hw * 0.5 ? 1 : q[1] > p.hw * 0.9 ? 0.3 : 0.7;
    return prof.map((s, k) => {
      const n0 = pitNoise(q[0] * 1.3 + p.x, q[1] * 1.3 + p.z), dd = s[0] * (0.85 + n0 * 0.4), w = pitW(p, [q[0] + ox / ol * dd, q[1] + oz / ol * dd]), nn = pitNoise(w[0] * 1.9, w[1] * 1.9), g0 = terrainG(w[0], w[1]);
      const y = g0 + (s[1] > 0 ? p.bh * k0 * s[1] * (0.72 + nn * 0.6) + 0.03 : s[1]), t = 0.8 + nn * 0.42; let c = [0.47 * t, 0.365 * t, 0.235 * t];
      if (s[2] > 0) { colorAt(w[0], w[1], g0, gc, 0); c = c.map((v, y1) => lerp(v, gc[y1] * 0.8, s[2])); }
      return [w[0], y, w[1], c[0], c[1], c[2], w[0] / 1.1, w[1] / 1.1];
    });
  });
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; for (let k = 0; k < prof.length - 1; k++) { const a = Bv[i][k], b = Bv[j][k], c = Bv[j][k + 1], d = Bv[i][k + 1]; if (others.length && (k ? [a, b, c, d].some((v) => inO(v[0], v[2], 0.02)) : inO((a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4, -0.02))) continue; Qd(b, a, d, c); } }
  const nSm = pos.length / 3;   // земля сглажена, дерево — с гранями
  // обшивка и настил подготовленного окопа: жерди вдоль передней стенки, колья, доски на дне
  if (p.wood) {
    const bx = (cx, cy, cz, sx, sy, sz, c) => {   // брусок в осях окопа
      const P8 = []; for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) { const w = pitW(p, [cx + a * sx / 2, cz + d * sz / 2]); P8.push([w[0], terrainG(...pitW(p, [cx, cz])) + cy + b * sy / 2, w[1]]); }
      const F = [[0, 1, 3, 2, 0.7], [4, 6, 7, 5, 0.7], [2, 3, 7, 6, 1.15], [0, 4, 5, 1, 0.5], [1, 5, 7, 3, 0.95], [0, 2, 6, 4, 0.8]];
      for (const f of F) { const q = [0, 1, 2, 3].map((k) => P8[f[k]].concat([c[0] * f[4], c[1] * f[4], c[2] * f[4], k * 0.4, (k & 1) * 0.3])); Qd(q[0], q[1], q[2], q[3]); }
    };
    const wd = [0.5, 0.38, 0.25];
    for (const sd of [-1, 1]) for (let y = 0; y < 5; y++) { const zz = sd * (p.hw - 0.09), t = 0.8 + ((y * 7 + (sd > 0 ? 3 : 0)) % 5) * 0.09; if (!inO(...pitW(p, [0, zz * 1.4]), 0)) bx(0, -D + 0.14 + y * 0.17, zz, p.hl * 2 - 0.24, 0.13, 0.05, wd.map((v) => v * t)); }
    for (const sd of [-1, 1]) for (let x = -p.hl + 0.3; x <= p.hl - 0.25; x += Math.max(0.7, (p.hl * 2 - 0.6) / Math.max(1, Math.round((p.hl * 2 - 0.6) / 1.1)))) if (!inO(...pitW(p, [x, sd * p.hw * 1.3]), 0)) bx(x, -D / 2 - 0.02, sd * (p.hw - 0.15), 0.08, D - 0.04, 0.07, [0.42, 0.31, 0.2]);
    for (let x = -p.hl + 0.18; x < p.hl - 0.1; x += 0.26) bx(x, -D + 0.05, 0, 0.2, 0.035, p.hw * 2 - 0.34, wd.map((v) => v * (0.72 + pitNoise(x * 9, p.x) * 0.3)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals(); g.computeBoundingSphere();
  { const nr = g.attributes.normal.array, M = new Map(), kk = new Array(nSm);
    for (let i = 0; i < nSm; i++) { const key = Math.round(pos[i * 3] * 200) + '_' + Math.round(pos[i * 3 + 1] * 200) + '_' + Math.round(pos[i * 3 + 2] * 200); let v = M.get(key); if (!v) M.set(key, v = [0, 0, 0]); v[0] += nr[i * 3]; v[1] += nr[i * 3 + 1]; v[2] += nr[i * 3 + 2]; kk[i] = v; }
    for (let i = 0; i < nSm; i++) { const v = kk[i], l = Math.hypot(v[0], v[1], v[2]) || 1; nr[i * 3] = v[0] / l; nr[i * 3 + 1] = v[1] / l; nr[i * 3 + 2] = v[2] / l; } }
  const m = new THREE.Mesh(g, PITM.mat || (PITM.mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: pitTex, side: THREE.DoubleSide })));
  m.receiveShadow = !!Q.sh; m.matrixAutoUpdate = false; scene.add(m); return m;
}
// вырыть окоп (или несколько связанных): [{x, z, a, len, wid, D, bh, wood}]
function pitAdd(list) {
  if (MAPM !== 'battle') return [];
  const add = list.map((o) => {
    const p = { x: o.x, z: o.z, a: o.a, ux: Math.cos(o.a), uz: -Math.sin(o.a), nx: Math.sin(o.a), nz: Math.cos(o.a), hl: o.len / 2, hw: (o.wid || 1.25) / 2, D: o.D || 1.1, bh: o.bh == null ? 0.22 : o.bh, wood: !!o.wood };
    p.R2 = Math.pow(Math.hypot(p.hl, p.hw) + PIT_BW, 2); p.y = terrainG(p.x, p.z);
    let t = 0; for (const a of [-1, 0, 1]) for (const b of [-1, 1]) t = Math.max(t, terrainG(p.x + p.ux * a * p.hl + p.nx * b * (p.hw + 1), p.z + p.uz * a * p.hl + p.nz * b * (p.hw + 1)) - p.y); p.top = t + p.bh + 0.1;
    PITS.push(p); return p;
  });
  const cells = new Set();
  for (const p of add) {
    const r = Math.sqrt(p.R2) + 1, R = Math.sqrt(p.R2) + 5;
    for (let i = (p.x - r - TH.x0) >> 3; i <= (p.x + r - TH.x0) >> 3; i++) for (let j = (p.z - r - TH.z0) >> 3; j <= (p.z + r - TH.z0) >> 3; j++) if (i >= 0 && j >= 0 && i < PITG.nx && j < PITG.nz) PITG.a[j * PITG.nx + i] = 1;
    for (let i = Math.floor((p.x - R - TCH.xs[0]) / TCH.step); i <= Math.floor((p.x + R - TCH.xs[0]) / TCH.step); i++) for (let j = Math.floor((p.z - R - TCH.zs[0]) / TCH.step); j <= Math.floor((p.z + R - TCH.zs[0]) / TCH.step); j++) if (i >= 0 && j >= 0 && i < TCH.xs.length - 1 && j < TCH.zs.length - 1) cells.add(j * 4096 + i);
  }
  for (const k of cells) pitCell(k & 4095, k >> 12);
  pitPatch();
  const redo = PITS.filter((q) => add.includes(q) || add.some((p) => Math.hypot(q.x - p.x, q.z - p.z) < q.hl + p.hl + 3));
  for (const q of redo) { if (q.mesh) { scene.remove(q.mesh); q.mesh.geometry.dispose(); } q.mesh = pitMesh(q); }
  grass.last.fill(1e9); grass.cx = 1e9;
  return add;
}
function pitPatch() {
  if (PITM.patch) { scene.remove(PITM.patch); PITM.patch.geometry.dispose(); PITM.patch = null; }
  let n = 0; for (const C of PITM.cells.values()) n += C.v.length; if (!n) return;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2); let k = 0;
  for (const C of PITM.cells.values()) for (const v of C.v) { pos[k * 3] = v[0]; pos[k * 3 + 1] = v[1]; pos[k * 3 + 2] = v[2]; nor[k * 3] = v[3]; nor[k * 3 + 1] = v[4]; nor[k * 3 + 2] = v[5]; col[k * 3] = v[6]; col[k * 3 + 1] = v[7]; col[k * 3 + 2] = v[8]; uv[k * 2] = v[0] / 5; uv[k * 2 + 1] = v[2] / 5; k++; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeBoundingSphere();
  const m = PITM.patch = new THREE.Mesh(g, GROUND_M); m.receiveShadow = !!Q.sh; m.matrixAutoUpdate = false; scene.add(m);
}
function pitClear() {
  if (!PITS.length) return;
  for (const p of PITS) if (p.mesh) { scene.remove(p.mesh); p.mesh.geometry.dispose(); }
  for (const C of PITM.cells.values()) { C.G.index.array.set(C.save, C.o); C.G.index.needsUpdate = true; }
  PITM.cells.clear(); PITS.length = 0; PITG.a.fill(0); pitPatch(); grass.last.fill(1e9); grass.cx = 1e9;
}
// трава: в окопе и на бруствере её нет, рядом примята, вперёд — расчищенный сектор обстрела
function pitGrass(x, z) {
  let k = 1;
  for (const p of PITS) {
    if (Math.abs(x - p.x) > 16 || Math.abs(z - p.z) > 16) continue;
    const d = pitDist(p, x, z); if (d < 0.95) return 0;
    k = Math.min(k, _pl[1] < 0 ? lerp(0.3, 1, smooth(5, 13, d)) : lerp(0.45, 1, smooth(1.2, 4, d)));
  }
  return k;
}
// ходьба в окопе: стенки держат, у стенки на полном ходу боец выбирается сам; шаг через край — спрыгивание вниз
let pitPush = 0;
function pitWalk(x0, z0, dt, mag, mx, my) {
  const a = pitAt(x0, z0), b = pitAt(P.x, P.z);
  if (a && !b && P.jy < a.D - 0.2) {
    const wx = P.x, wz = P.z; pitLoc(a, wx, wz, _pl);
    const lx = clamp(_pl[0], -a.hl + 0.02, a.hl - 0.02), lz = clamp(_pl[1], -a.hw + 0.02, a.hw - 0.02);
    P.x = a.x + a.ux * lx + a.nx * lz; P.z = a.z + a.uz * lx + a.nz * lz;
    pitPush = mag > 0.8 && my > 0.7 && AIM.mode === 'hip' && P.stance === 0 && P.jy <= 0 && Math.hypot(P.x - x0, P.z - z0) < 0.45 * Math.hypot(wx - x0, wz - z0) ? pitPush + dt : 0;
    if (pitPush > 0.7) { pitPush = 0; const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), v = pitExit(mx * cy - my * sy, -mx * sy - my * cy); if (v) vaultGo(v); }
    return;
  }
  pitPush = 0;
  if (!!a === !!b) return;
  const g0 = terrainH(x0, z0), g1 = terrainH(P.x, P.z);
  if (g1 < g0 - 0.4) P.jy += g0 - g1; else if (g1 > g0 + 0.4) P.jy = Math.max(0, P.jy - (g1 - g0));
}
function pitExit(dx, dz) {
  if (!PITS.length || !pitAt(P.x, P.z)) return null;
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  for (let d = 0.1; d < 1.7; d += 0.1) if (!pitAt(P.x + dx * d, P.z + dz * d)) {
    const x = P.x + dx * (d + 0.8), z = P.z + dz * (d + 0.8); if (pitAt(x, z)) return null;
    return HOOK.pitFree && !HOOK.pitFree(x, z) ? null : { x, z, h: 0.55, out: true };
  }
  return null;
}
const _c3r = [0, 0, 0];
if (MAPM === 'range') (function buildTerrain() {
  const N = Q.terr, EXT = 6000, P = 1.9, n1 = N + 1;
  const pos = new Float32Array(n1 * n1 * 3), col = new Float32Array(n1 * n1 * 3), uv = new Float32Array(n1 * n1 * 2);
  const warp = (u) => Math.sign(u) * Math.pow(Math.abs(u), P) * EXT;
  let k = 0;
  for (let j = 0; j < n1; j++) {
    const z = warp(j / N * 2 - 1);
    for (let i = 0; i < n1; i++) {
      const x = warp(i / N * 2 - 1);
      const h = terrainH(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 5; uv[k * 2 + 1] = z / 5;
      colorAt(x, z, h, _c3r, 0); const r = _c3r[0], g = _c3r[1], b = _c3r[2];
      col[k * 3] = r; col[k * 3 + 1] = g; col[k * 3 + 2] = b;
      k++;
    }
  }
  const idx = new Uint32Array(N * N * 6); let q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, groundMat());
  m.name = 'terrain'; m.receiveShadow = !!Q.sh;
  scene.add(m);
})();

/* ---------------- трава вокруг игрока ---------------- */
const GRASS_PATCH = 70;
const grassU = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2() }, uNear: { value: 2.6 }, uMow: { value: MAPM === 'range' ? 1 : 0 }, uCam: { value: new V3() } };   // uCam: Lambert-материалам three.js не передаёт cameraPosition
const grass = (function () {
  const blades = 4, pos = [], col = [];
  for (let b = 0; b < blades; b++) {
    const a = Math.random() * Math.PI, ox = gauss() * 0.06, oz = gauss() * 0.06, w = 0.022 + Math.random() * 0.02, hgt = 0.4 + Math.random() * 0.4, lean = gauss() * 0.15;
    const ca = Math.cos(a), sa = Math.sin(a);
    pos.push(ox - ca * w, 0, oz - sa * w, ox + ca * w, 0, oz + sa * w, ox + lean * sa, hgt, oz + lean * ca);
    const dry = b === 3;   // одна травинка из четырёх — сухая, соломенная
    col.push(0.13, 0.17, 0.07, 0.13, 0.17, 0.07, dry ? 0.72 : 0.5, dry ? 0.66 : 0.6, dry ? 0.43 : 0.25);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // нормали травинок смотрят почти вверх — трава освещена как земля под ней и не чернеет против солнца
  const nr = geo.attributes.normal.array;
  for (let i = 0; i < nr.length; i += 3) { const x = nr[i] * 0.3, z = nr[i + 2] * 0.3, l = Math.hypot(x, 1, z); nr[i] = x / l; nr[i + 1] = 1 / l; nr[i + 2] = z / l; }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('( gl_FrontFacing ) ? vLightFront : vLightBack', 'vLightFront').replace('( gl_FrontFacing ) ? vIndirectFront : vIndirectBack', 'vIndirectFront');
    sh.uniforms.uTime = grassU.uTime; sh.uniforms.uWind = grassU.uWind; sh.uniforms.uNear = grassU.uNear; sh.uniforms.uMow = grassU.uMow; sh.uniforms.uCam = grassU.uCam;
    sh.vertexShader = 'uniform float uTime;\nuniform vec2 uWind;\nuniform float uNear;\nuniform float uMow;\nuniform vec3 uCam;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      'vec3 transformed = vec3(position);\n' +
      '#ifdef USE_INSTANCING\n vec3 wp = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;\n#else\n vec3 wp = vec3(0.0);\n#endif\n' +
      'float bend = position.y * position.y;\n' +
      'float gst = 0.55 + 0.45 * sin(uTime * 1.9 + wp.x * 0.17 + wp.z * 0.13) * sin(uTime * 0.7 + wp.z * 0.05);\n' +
      'transformed.xz += uWind * bend * gst + vec2(sin(uTime*3.1+wp.x), cos(uTime*2.7+wp.z)) * 0.03 * bend;\n' +
      'float dc = length(wp.xz - uCam.xz);\n' +
      'transformed.y *= smoothstep(0.6, uNear, dc) * (1.0 - smoothstep(24.0, 34.0, dc));\n' +
      'float mwx = 1.0 - smoothstep(13.0, 18.0, abs(wp.x));\n' +
      'float mwz = smoothstep(-36.0, -26.0, wp.z) * (1.0 - smoothstep(9.0, 13.0, wp.z));\n' +
      'transformed.y *= 1.0 - 0.75 * mwx * mwz * uMow;\n');
  };
  const N = Q.grass;
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.frustumCulled = false;
  const offs = new Float32Array(N * 3), last = new Float64Array(N * 2).fill(1e9), wc = new THREE.Color(1, 1, 1);
  for (let i = 0; i < N; i++) { offs[i * 3] = Math.random() * GRASS_PATCH; offs[i * 3 + 1] = Math.random() * GRASS_PATCH; offs[i * 3 + 2] = 0.5 + Math.random() * 0.45; mesh.setColorAt(i, wc); }
  scene.add(mesh);
  return { mesh, offs, last, N, cx: 1e9, cz: 1e9 };
})();
const _m4 = new THREE.Matrix4(), _gc3 = [0, 0, 0], _gcol = new THREE.Color();
// трава берёт цвет земли под собой (сухие проплешины, грязь у реки, лесная подстилка), на крутых склонах её меньше;
// пересчитываются только травинки, перескочившие на другой край участка
function updateGrass(px, pz) {
  if (Math.abs(px - grass.cx) < 4.5 && Math.abs(pz - grass.cz) < 4.5) return;
  grass.cx = px; grass.cz = pz;
  const P = GRASS_PATCH, o = grass.offs, L = grass.last; let ch = 0;
  for (let i = 0; i < grass.N; i++) {
    const x = o[i * 3] + P * Math.round((px - o[i * 3]) / P);
    const z = o[i * 3 + 1] + P * Math.round((pz - o[i * 3 + 1]) / P);
    if (x === L[i * 2] && z === L[i * 2 + 1]) continue;
    L[i * 2] = x; L[i * 2 + 1] = z; ch++;
    const gy = terrainH(x, z), sl = Math.hypot(terrainH(x + 1, z) - gy, terrainH(x, z + 1) - gy);
    colorAt(x, z, gy, _gc3, sl);
    const s = o[i * 3 + 2] * (1 - smooth(0.3, 0.9, sl) * 0.75);
    const sc = gy < -1.1 ? 0 : PITS.length ? s * pitGrass(x, z) : s;
    _m4.makeScale(sc, sc, sc); _m4.setPosition(x, gy - 0.02, z);
    grass.mesh.setMatrixAt(i, _m4);
    const v = 0.9 + (o[i * 3 + 2] - 0.5) * 0.45;
    _gcol.setRGB(clamp(0.5 + _gc3[0] / 0.74, 0.7, 1.35) * v, clamp(0.5 + _gc3[1] / 0.9, 0.7, 1.25) * v, clamp(0.5 + _gc3[2] / 0.38, 0.7, 1.3) * v);
    grass.mesh.setColorAt(i, _gcol);
  }
  if (ch) { grass.mesh.instanceMatrix.needsUpdate = true; grass.mesh.instanceColor.needsUpdate = true; }
}

/* ---------------- кусты и деревья ---------------- */
// сборка нескольких кусков в одну геометрию с «запечённым» затенением: низ и нутро кроны темнее, верх светлее
function mergeFoliage(parts) {
  let n = 0;
  const gs = parts.map((pt) => { const g = pt.g.index ? pt.g.toNonIndexed() : pt.g.clone(); g.applyMatrix4(pt.m); n += g.attributes.position.count; return g; });
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  gs.forEach((g, k) => {
    const pt = parts[k], a = g.attributes.position.array, cnt = g.attributes.position.count;
    pos.set(a, o * 3);
    for (let i = 0; i < cnt; i++) {
      const y = a[i * 3 + 1], t = clamp((y - pt.y0) / (pt.y1 - pt.y0), 0, 1), f = lerp(pt.ao0, pt.ao1, t) * (pt.jit ? 0.92 + hash2(Math.round(a[i * 3] * 97), Math.round(y * 89 + a[i * 3 + 2] * 53)) * 0.16 : 1);
      col[(o + i) * 3] = pt.c[0] * f; col[(o + i) * 3 + 1] = pt.c[1] * f; col[(o + i) * 3 + 2] = pt.c[2] * f;
    }
    o += cnt;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}
// комок листвы: икосаэдр с неровной поверхностью (одинаковый сдвиг у общих вершин — без дыр)
function lumpGeo(r, seed) {
  const g = new THREE.IcosahedronGeometry(r, 0), a = g.attributes.position.array;
  for (let i = 0; i < a.length; i += 3) { const k = 0.82 + hash2(Math.round(a[i] * 50) + seed * 7, Math.round(a[i + 1] * 50) * 31 + Math.round(a[i + 2] * 50)) * 0.36; a[i] *= k; a[i + 1] *= k; a[i + 2] *= k; }
  return g;
}
// качание крон и кустов на ветру (в вершинном шейдере, без нагрузки на процессор)
function swayMat(mat, amp) {
  mat.customProgramCacheKey = () => 'sway' + amp;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = grassU.uTime; sh.uniforms.uWind = grassU.uWind;
    sh.vertexShader = 'uniform float uTime;\nuniform vec2 uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      'vec3 transformed = vec3(position);\n#ifdef USE_INSTANCING\n vec3 wp = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;\n#else\n vec3 wp = vec3(0.0);\n#endif\n' +
      'float sw = 0.6 + 0.4 * sin(uTime * 1.3 + wp.x * 0.13 + wp.z * 0.09) + 0.15 * sin(uTime * 3.1 + wp.z * 0.4 + position.x * 3.0);\n' +
      'transformed.xz += uWind * ' + amp.toFixed(2) + ' * max(position.y, 0.0) * sw;\n');
  };
  return mat;
}
const _tm = new THREE.Matrix4(), _tq = new THREE.Quaternion(), _ts = new V3(), _tp = new V3(), _ty = new V3(0, 1, 0);
const tm = (x, y, z, sx, sy, sz, ry) => { _tq.setFromAxisAngle(_ty, ry || 0); _ts.set(sx, sy, sz == null ? sx : sz); _tp.set(x, y, z); return _tm.clone().compose(_tp, _tq, _ts); };
// ель: три яруса и макушка; лиственное дерево: крона из нескольких комков
const LOWG = Q.terr <= 150;   // на низком качестве — ели в два яруса и кроны из трёх комков
const PINE_G = mergeFoliage([
  { g: new THREE.ConeGeometry(1, LOWG ? 0.6 : 0.46, LOWG ? 6 : 8), m: tm(0, LOWG ? 0.3 : 0.23, 0, 1, 1, 1, 0), c: [1, 1, 1], y0: 0, y1: 0.6, ao0: 0.5, ao1: 0.95 },
  { g: new THREE.ConeGeometry(0.78, 0.42, 8), m: tm(0, 0.5, 0, 1, 1, 1, 0.4), c: [1, 1, 1], y0: 0.29, y1: 0.71, ao0: 0.6, ao1: 1.02 },
  { g: new THREE.ConeGeometry(0.54, LOWG ? 0.6 : 0.38, LOWG ? 6 : 7), m: tm(0, LOWG ? 0.76 : 0.74, 0, 1, 1, 1, 0.9), c: [1, 1, 1], y0: 0.55, y1: 1.06, ao0: 0.68, ao1: 1.1 },
  { g: new THREE.ConeGeometry(0.26, 0.26, 6), m: tm(0, 0.93, 0, 1, 1, 1, 0.2), c: [1, 1, 1], y0: 0.8, y1: 1.06, ao0: 0.78, ao1: 1.12 },
].filter((x, i) => !LOWG || i === 0 || i === 2));
const CROWN_G = mergeFoliage([
  { g: lumpGeo(1, 1), m: tm(0, 0, 0, 1, 0.86, 1, 0), c: [1, 1, 1], y0: -0.9, y1: 0.9, ao0: 0.5, ao1: 1.05, jit: 1 },
  { g: lumpGeo(0.72, 2), m: tm(0.55, 0.32, 0.2, 1, 0.9, 1, 1), c: [1, 1, 1], y0: -0.35, y1: 1.0, ao0: 0.62, ao1: 1.1, jit: 1 },
  { g: lumpGeo(0.66, 3), m: tm(-0.5, 0.26, -0.3, 1, 0.9, 1, 2), c: [1, 1, 1], y0: -0.4, y1: 0.9, ao0: 0.6, ao1: 1.08, jit: 1 },
  { g: lumpGeo(0.6, 4), m: tm(0.05, 0.58, -0.05, 1, 0.85, 1, 3), c: [1, 1, 1], y0: 0.1, y1: 1.1, ao0: 0.72, ao1: 1.14, jit: 1 },
  { g: lumpGeo(0.55, 5), m: tm(-0.15, -0.35, 0.55, 1, 0.8, 1, 4), c: [1, 1, 1], y0: -0.8, y1: 0.1, ao0: 0.48, ao1: 0.85, jit: 1 },
].slice(0, LOWG ? 3 : 5));
const BUSH_G = mergeFoliage([
  { g: lumpGeo(1, 6), m: tm(0, 0, 0, 1, 0.8, 1, 0), c: [1, 1, 1], y0: -0.7, y1: 0.8, ao0: 0.48, ao1: 1.05, jit: 1 },
  { g: lumpGeo(0.7, 7), m: tm(0.62, -0.1, 0.25, 1, 0.75, 1, 1), c: [1, 1, 1], y0: -0.6, y1: 0.5, ao0: 0.5, ao1: 1.02, jit: 1 },
  { g: lumpGeo(0.62, 8), m: tm(-0.58, -0.12, -0.2, 1, 0.7, 1, 2), c: [1, 1, 1], y0: -0.6, y1: 0.4, ao0: 0.5, ao1: 1.0, jit: 1 },
]);
// растительность — участками: каждый участок отдельной пачкой со своей сферой, поэтому рисуется
// только то, что попало в кадр (и в карту теней — только ближние). Вдали — упрощённые модели (LOD).
const FOL = [];   // { near:[mesh], far:[mesh], c:V3, r, cull }
function shallowGeo(g, c, r) { const n = new THREE.BufferGeometry(); for (const k in g.attributes) n.setAttribute(k, g.attributes[k]); if (g.index) n.setIndex(g.index); n.boundingSphere = new THREE.Sphere(c.clone(), r); n.boundingBox = null; return n; }
function chunkInst(items, cell, parts, opt) {
  // items: [{x, z, m:[Matrix4 по частям], c:[Color|null]}], parts: [{g, gFar, mat, sh, r}]
  const cells = new Map();
  for (const it of items) { const k = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell); let L = cells.get(k); if (!L) cells.set(k, L = []); L.push(it); }
  for (const L of cells.values()) {
    let cx = 0, cz = 0, cy = 0; for (const it of L) { cx += it.x; cz += it.z; cy += it.y; } cx /= L.length; cz /= L.length; cy /= L.length;
    let R = 0; for (const it of L) R = Math.max(R, Math.hypot(it.x - cx, it.z - cz));
    const ch = { near: [], far: [], c: new V3(cx, cy, cz), r: R + 12, cull: opt.cull || 0, lod: opt.lod || 0 };
    parts.forEach((pt, pi) => {
      const use = L.filter((it) => it.m[pi]); if (!use.length) return;
      for (const far of [false, true]) {
        const g0 = far ? pt.gFar : pt.g; if (!g0) continue;
        const im = new THREE.InstancedMesh(shallowGeo(g0, ch.c, ch.r + (pt.r || 10)), pt.mat, use.length);
        use.forEach((it, i) => { im.setMatrixAt(i, it.m[pi]); if (it.c[pi]) im.setColorAt(i, it.c[pi]); });
        im.castShadow = !far && !!pt.sh && !!Q.sh; im.frustumCulled = true; im.visible = !far;
        scene.add(im); (far ? ch.far : ch.near).push(im);
      }
    });
    FOL.push(ch);
  }
}
// раз в ~0,25 с: ближние — подробные, дальние — упрощённые; мелочь (кусты) вдали не рисуем.
// В прицеле дистанция делится на кратность — в оптику видно подробно.
const _fc = new V3(); let folT = 0;
function updateFoliage(dt, force) {
  if ((folT -= dt) > 0 && !force) return; folT = 0.25;
  const k = camera.fov / (S.fov || 65); camera.getWorldPosition(_fc);
  for (const ch of FOL) {
    const d = Math.max(0, Math.hypot(ch.c.x - _fc.x, ch.c.z - _fc.z) - ch.r * 0.6) * k;
    const vis = !ch.cull || d < ch.cull, near = vis && (!ch.lod || d < ch.lod || !ch.far.length);
    for (const m of ch.near) m.visible = near;
    for (const m of ch.far) m.visible = vis && !near;
  }
}
// упрощённые модели: ель — один конус, крона и куст — один комок
const PINE_F = (() => { const g = new THREE.ConeGeometry(0.8, 1.06, 5); g.translate(0, 0.53, 0); return mergeFoliage([{ g, m: new THREE.Matrix4(), c: [1, 1, 1], y0: 0, y1: 1.06, ao0: 0.55, ao1: 1.05 }]); })();
const CROWN_F = mergeFoliage([{ g: lumpGeo(1.1, 1), m: tm(0, 0.1, 0, 1, 0.9, 1, 0), c: [1, 1, 1], y0: -0.9, y1: 1.0, ao0: 0.55, ao1: 1.08, jit: 1 }]);
const BUSH_F = mergeFoliage([{ g: lumpGeo(1.15, 6), m: tm(0, 0, 0, 1.1, 0.75, 1, 0), c: [1, 1, 1], y0: -0.7, y1: 0.8, ao0: 0.5, ao1: 1.05, jit: 1 }]);
const TRUNK_G = (() => { const g = new THREE.CylinderGeometry(0.14, 0.3, 1, 6); g.translate(0, 0.5, 0); return g; })();
const TRUNK_F = (() => { const g = new THREE.CylinderGeometry(0.14, 0.3, 1, 3, 1, true); g.translate(0, 0.5, 0); return g; })();
if (MAPM === 'battle') (function buildForests() {
  const trunkM = new THREE.MeshLambertMaterial({ color: 0x4a3c2c }), pineM = swayMat(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.12), leafM = swayMat(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.18);
  const items = [];
  for (const f of FORESTS) {
    const n = f.n || Math.min(140, Math.round(f.r * f.r / 160) + (f.belt ? 3 : 0));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, rr = Math.sqrt(Math.random()) * f.r;
      const x = f.x + Math.cos(a) * rr, z = f.z + Math.sin(a) * rr, gy = terrainH(x, z);
      if (gy < -0.8) continue;
      const h = 7 + Math.random() * 9, pine = Math.random() < 0.45, ry = Math.random() * TAU;
      const mt = new THREE.Matrix4().makeScale(1, h * (pine ? 0.45 : 0.62), 1); mt.setPosition(x, gy - 0.2, z);
      addObst({ x, z, r: 0.24, y0: gy - 0.5, y1: gy - 0.2 + h * (pine ? 0.45 : 0.6) });
      const col = new THREE.Color();
      if (pine) {
        const w = 2 + Math.random() * 1.6, v = 0.85 + Math.random() * 0.3; col.setRGB(0.2 * v, 0.29 * v, 0.15 * v);
        items.push({ x, z, y: gy + h * 0.5, m: [mt, tm(x, gy + h * 0.22, z, w, h * 0.82, w, ry), null], c: [null, col, null] });
      } else {
        const w = 2.6 + Math.random() * 2.2, v = 0.85 + Math.random() * 0.3, au = Math.random() < 0.12;
        col.setRGB((au ? 0.42 : 0.27) * v, (au ? 0.4 : 0.37) * v, (au ? 0.16 : 0.15) * v);
        items.push({ x, z, y: gy + h * 0.5, m: [mt, null, tm(x, gy + h * 0.66, z, w, w * 0.9, w, ry)], c: [null, null, col] });
      }
    }
  }
  chunkInst(items, 160, [{ g: TRUNK_G, gFar: TRUNK_F, mat: trunkM, sh: 1, r: 4 }, { g: PINE_G, gFar: PINE_F, mat: pineM, sh: 1, r: 14 }, { g: CROWN_G, gFar: CROWN_F, mat: leafM, sh: 1, r: 14 }], { lod: 260 });
})();
(function buildVegetation() {
  const bushM = swayMat(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.1), items = [];
  let n = 0, guard = 0;
  while (n < Q.bushes && guard++ < 20000) {
    const x = (Math.random() * 2 - 1) * 1600, z = -2600 + Math.random() * 3300;
    if (MAPM === 'range' && Math.abs(x) < 50 && z < 40 && z > -1750) continue;
    if (MAPM === 'range' && Math.hypot(x, z) < 35) continue;
    if (MAPM === 'battle' && (Math.hypot(x * 0.85, z - 40) < 260 || terrainH(x, z) < -0.5)) continue;
    const s = 0.6 + Math.random() * 1.8, gy = terrainH(x, z);
    const col = new THREE.Color(), dry = Math.random() < 0.3, v = 0.85 + Math.random() * 0.3;
    if (dry) col.setRGB(0.42 * v, 0.4 * v, 0.22 * v); else col.setRGB(0.25 * v, 0.33 * v, 0.14 * v);
    items.push({ x, z, y: gy, m: [tm(x, gy + s * 0.22, z, s * 1.15, s * 0.7, s, Math.random() * TAU)], c: [col] });
    n++;
  }
  chunkInst(items, 320, [{ g: BUSH_G, gFar: BUSH_F, mat: bushM, sh: 0, r: 4 }], { lod: 220, cull: 1300 });
  // одиночные деревья (вяз/тополь) по краям поля
  const trunkM = new THREE.MeshLambertMaterial({ color: 0x4a3c2c }), crownM = swayMat(new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color(0.27, 0.37, 0.15) }), 0.18);
  for (let i = 0; i < (MAPM === 'range' ? 16 : 0); i++) {
    const side = i % 2 ? 1 : -1, x = side * (90 + Math.random() * 600), z = 80 - Math.random() * 2200;
    const g = new THREE.Group(), h = 5 + Math.random() * 6;
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, h, 6), trunkM); tr.position.y = h / 2; g.add(tr);
    const cr = new THREE.Mesh(CROWN_G, crownM), w = 2.4 + Math.random() * 1.6; cr.scale.set(w, w * 0.9, w); cr.rotation.y = Math.random() * TAU; cr.position.y = h + 0.3; g.add(cr);
    g.position.set(x, terrainH(x, z) - 0.2, z);
    g.traverse((c) => { c.castShadow = !!Q.sh; });
    scene.add(g);
  }
})();

/* ---------------- облака ---------------- */
const clouds = [];
for (let i = 0; i < 26; i++) {
  const m = new THREE.SpriteMaterial({ map: cloudTex, color: 0xffffff, transparent: true, depthWrite: false, fog: false, opacity: 0.8, toneMapped: false });
  const s = new THREE.Sprite(m);
  const a = Math.random() * TAU, r = 3500 + Math.random() * 3500;
  s.position.set(Math.cos(a) * r, 500 + Math.random() * 1200, Math.sin(a) * r - 800);
  const sc = 900 + Math.random() * 1500; s.scale.set(sc, sc * 0.4, 1);
  s.renderOrder = -5; scene.add(s); clouds.push(s);
}

/* ---------------- стрельбище: огневой рубеж ---------------- */
if (MAPM === 'range') (function buildFiringLine() {
  const mat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 2.2), new THREE.MeshLambertMaterial({ color: 0x3f4a2e }));
  mat.position.set(0, terrainH(0, 0) + 0.02, 0.3); scene.add(mat);
  const bagM = new THREE.MeshLambertMaterial({ color: 0x9a8a66 });
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.32), bagM); b.position.set(-7 + i * 0.6, terrainH(-7 + i * 0.6, -1.5) + 0.12, -1.5); b.rotation.y = gauss() * 0.1; scene.add(b); }
  const wood = new THREE.MeshLambertMaterial({ color: 0x7a6040 });
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.8), wood); top.position.y = 0.9; table.add(top);
  [[-0.7, -0.33], [0.7, -0.33], [-0.7, 0.33], [0.7, 0.33]].forEach((p) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.06), wood); l.position.set(p[0], 0.45, p[1]); table.add(l); });
  table.position.set(3.2, terrainH(3.2, 1.2), 1.2); scene.add(table);
})();

/* ---------------- мишени ---------------- */
const targets = [];
const targetMeshes = [];
const woodM = new THREE.MeshLambertMaterial({ color: 0x6b5236 });
const steelFrameM = new THREE.MeshLambertMaterial({ color: 0x34372f });
const SIL = [[-0.25, 0], [0.25, 0], [0.25, 0.95], [0.2, 1.1], [0.09, 1.17], [0.1, 1.3], [0.065, 1.43], [0, 1.47], [-0.065, 1.43], [-0.1, 1.3], [-0.09, 1.17], [-0.2, 1.1], [-0.25, 0.95]];
function inPoly(x, y, P) {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function faceShooter(g, x, z) { g.rotation.y = Math.atan2(-x, -z); }
function frameVectors(T, g) {
  const th = g.rotation.y;
  T.n = new V3(Math.sin(th), 0, Math.cos(th));
  T.u = new V3(Math.cos(th), 0, -Math.sin(th));
}
function makeSign(D, x, z) {
  const c = canvasTex(256, 128, (ctx) => { ctx.fillStyle = '#efe9d2'; ctx.fillRect(0, 0, 256, 128); ctx.strokeStyle = '#222'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 248, 120); ctx.fillStyle = '#1d1d1d'; ctx.font = 'bold 84px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(D), 128, 70); });
  const w = Math.max(0.6, D * 0.0016);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), new THREE.MeshLambertMaterial({ map: c, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  const g = new THREE.Group(); g.add(m); m.position.y = w / 4 + 0.25;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), woodM); post.position.y = 0.12; g.add(post);
  g.position.set(x, terrainH(x, z), z); faceShooter(g, x, z);
  scene.add(g);
  return g;
}
const signs = [];
function makeRing(D, x, R) {
  const z = -D, S = R * 1.15;
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  const g = new THREE.Group();
  const gy = terrainH(x, z), cy = 1.0 + S;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2 * S, 2 * S), new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  board.position.y = cy; g.add(board);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2 * S + 0.06, 2 * S + 0.06, 0.03), woodM); back.position.set(0, cy, -0.025); g.add(back);
  [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, cy + S + 0.5, 0.07), woodM); p.position.set(s * (S + 0.06), (cy + S - 0.5) / 2, -0.05); g.add(p); });
  g.position.set(x, gy, z); faceShooter(g, x, z); scene.add(g);
  const T = { kind: 'ring', D, R, S, g, mesh: board, cv, ctx, tex, c: new V3(x, gy + cy, z), hits: [], score: 0 };
  frameVectors(T, g);
  board.userData.T = T; targetMeshes.push(board);
  paintRing(T);
  targets.push(T);
  signs.push(makeSign(D, x + S + 0.9 + D * 0.001, z));
}
function paintRing(T) {
  const c = T.ctx, P = 256 / 1.15;
  c.fillStyle = '#d6cdb0'; c.fillRect(0, 0, 512, 512);
  for (let k = 1; k <= 10; k++) {
    const r = P * (11 - k) / 10;
    c.beginPath(); c.arc(256, 256, r, 0, TAU);
    c.fillStyle = k <= 6 ? '#f3f0e4' : '#1c1c1a'; c.fill();
    c.lineWidth = 2; c.strokeStyle = k <= 6 ? '#2a2a28' : '#d8d6cc'; c.stroke();
  }
  c.fillStyle = '#2a2a28'; c.font = 'bold 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let k = 1; k <= 8; k++) { const r = P * (10.5 - k) / 10; if (k >= 7) c.fillStyle = '#e6e4da'; c.fillText(String(k), 256, 256 - r); c.fillText(String(k), 256, 256 + r); }
  c.strokeStyle = '#e6e4da'; c.lineWidth = 2; c.beginPath(); c.moveTo(250, 256); c.lineTo(262, 256); c.moveTo(256, 250); c.lineTo(256, 262); c.stroke();
  const hr = Math.max(3, 0.016 / T.S * 256);
  T.hits.forEach((h, i) => {
    const px = 256 + h.a / T.S * 256, py = 256 - h.b / T.S * 256;
    const last = i === T.hits.length - 1;
    c.beginPath(); c.arc(px, py, hr, 0, TAU); c.fillStyle = '#050505'; c.fill();
    c.lineWidth = 2; c.strokeStyle = '#8a8270'; c.stroke();
    if (last) { c.beginPath(); c.arc(px, py, hr * 2.6, 0, TAU); c.lineWidth = 4; c.strokeStyle = '#ff8a1c'; c.stroke(); }
  });
  T.tex.needsUpdate = true;
}
function makeSteel(D, x) {
  const z = -D;
  const g = new THREE.Group();
  const gy = terrainH(x, z);
  [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.15, 0.06), steelFrameM); p.position.set(s * 0.5, 1.0, 0); g.add(p); });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.06), steelFrameM); bar.position.y = 2.05; g.add(bar);
  const pivot = new THREE.Group(); pivot.position.y = 2.0; g.add(pivot);
  const shape = new THREE.Shape(); SIL.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  const geo = new THREE.ShapeGeometry(shape);
  const uv = geo.attributes.uv, pp = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pp.getX(i) + 0.3) / 0.6, pp.getY(i) / 1.5);
  geo.translate(0, -1.57, 0);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 320;
  const ctx = cv.getContext('2d'); const tex = new THREE.CanvasTexture(cv);
  const plate = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
  pivot.add(plate);
  [-0.12, 0.12].forEach((s) => { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.12, 0.01), steelFrameM); ch.position.set(s, -0.05, 0); pivot.add(ch); });
  g.position.set(x, gy, z); faceShooter(g, x, z); scene.add(g);
  // центр пластины (в состоянии покоя): низ на высоте 0.43 м
  const T = { kind: 'steel', D, g, pivot, mesh: plate, cv, ctx, tex, c: new V3(x, gy + 0.43 + 0.735, z), bottom: 0.43, swing: 0, swingV: 0, hits: [], score: 0 };
  frameVectors(T, g);
  plate.userData.T = T; targetMeshes.push(plate);
  paintSteel(T);
  targets.push(T);
  signs.push(makeSign(D, x + 1.1 + D * 0.001, z));
}
function paintSteel(T) {
  const c = T.ctx;
  c.fillStyle = '#e9ebe4'; c.fillRect(0, 0, 128, 320);
  c.strokeStyle = '#b7bbb0'; c.lineWidth = 3; c.strokeRect(2, 2, 124, 316);
  T.hits.forEach((h, i) => {
    const px = (h.a + 0.3) / 0.6 * 128, py = 320 - h.b / 1.5 * 320;
    const last = i === T.hits.length - 1;
    c.fillStyle = '#4c4f4a'; c.beginPath(); c.arc(px, py, 5, 0, TAU); c.fill();
    c.fillStyle = 'rgba(80,82,78,.55)';
    for (let s = 0; s < 6; s++) { const a = Math.random() * TAU, r = 6 + Math.random() * 5; c.beginPath(); c.arc(px + Math.cos(a) * r, py + Math.sin(a) * r, 1.8, 0, TAU); c.fill(); }
    if (last) { c.beginPath(); c.arc(px, py, 12, 0, TAU); c.lineWidth = 3; c.strokeStyle = '#ff8a1c'; c.stroke(); }
  });
  T.tex.needsUpdate = true;
}
// раскладка: углы мишеней разнесены, чтобы ближние не закрывали дальние
[[100, -8, 0.25], [200, 8, 0.25], [300, -14, 0.3], [400, 14, 0.4], [500, -4, 0.5], [600, -30, 0.5], [700, -22, 0.6], [800, 6, 0.6], [1000, -16, 0.75], [1200, 20, 0.9], [1500, 0, 1.0]]
  .forEach((t) => makeRing(t[0], t[1], t[2]));
[[150, 16], [250, -24], [350, 4], [450, -28], [650, 30], [900, -22], [1100, 28]].forEach((t) => makeSteel(t[0], t[1]));

/* ---------------- ветроуказатели ---------------- */
const socks = [];
(function buildSocks() {
  const tex = canvasTex(32, 128, (c) => { for (let i = 0; i < 5; i++) { c.fillStyle = i % 2 ? '#f2f0ea' : '#f06a1d'; c.fillRect(0, i * 25.6, 32, 25.6); } });
  const geo = new THREE.CylinderGeometry(0.09, 0.24, 1.4, 12, 1, true);
  geo.translate(0, -0.7, 0);  // широкая часть у мачты
  geo.rotateZ(Math.PI / 2);   // вдоль +X
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  [[-30, -60], [32, -300], [-36, -600], [38, -900], [-40, -1200], [30, -1480]].forEach((p) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 4.5, 6), steelFrameM); pole.position.y = 2.25; g.add(pole);
    const pv = new THREE.Group(); pv.position.y = 4.4; pv.rotation.order = 'YZX'; g.add(pv);
    const sock = new THREE.Mesh(geo, mat); pv.add(sock);
    g.position.set(p[0], terrainH(p[0], p[1]), p[1]);
    scene.add(g);
    socks.push({ pv, z: p[1], ph: Math.random() * 10 });
  });
})();

/* ---------------- дождь ---------------- */
const RAIN_N = IS_TOUCH ? 900 : 2200;
const rain = (function () {
  const pos = new Float32Array(RAIN_N * 6);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab4bd, transparent: true, opacity: 0.45 }));
  l.frustumCulled = false; l.visible = false; scene.add(l);
  const seeds = new Float32Array(RAIN_N * 3);
  for (let i = 0; i < RAIN_N; i++) { seeds[i * 3] = Math.random() * 40 - 20; seeds[i * 3 + 1] = Math.random() * 20; seeds[i * 3 + 2] = Math.random() * 40 - 20; }
  return { l, pos, seeds, geo };
})();

/* ---------------- погода: применение к сцене ---------------- */
function applyWeatherVisuals() {
  const w = WEATHER[S.weather];
  skyU.top.value.setHex(w.top); skyU.hor.value.setHex(w.hor); skyU.sunI.value = w.sun; skyU.night.value = w.nk != null ? w.nk : w.dark ? 0.3 : w.night ? 1 : 0;
  const sd = w.sd || [-0.45, 0.5, 0.55]; SUN_DIR.set(sd[0], sd[1], sd[2]).normalize(); sun.color.setHex(w.sc || 0xfff1d6);
  hemi.color.setHex(w.hc != null ? w.hc : w.sd ? 0xc9b8d0 : 0xd6e6ff);
  scene.fog.color.setHex(w.hor); scene.fog.density = w.fog;
  sun.intensity = w.sun; hemi.intensity = w.hemi;
  clouds.forEach((c, i) => { c.visible = i / clouds.length < w.clouds + 0.05; c.material.color.setHex(w.cc || (w.rain ? 0x8a9097 : w.clouds > 0.9 ? 0xc5c9cc : 0xffffff)); c.material.opacity = w.clouds > 0.9 ? 0.95 : 0.8; });
  rain.l.visible = !!w.rain;
  renderer.setClearColor(w.hor);
  if (typeof VIS !== 'undefined') { VIS.hemi0 = null; setVision(VIS.mode); }
}

/* ---------------- смена дня и ночи в бою ----------------
   день → закат → ночь → рассвет → день; переходы плавные (цвет неба, туман, солнце), «ночь» для ИИ и приборов — с середины сумерек */
const DN = { on: false, base: 'clear', t: 0, acc: 9, ph: [] };
Object.defineProperty(WEATHER, 'cyc', { value: { name: 'Смена суток', t: 15, p: 745, h: 60, fog: 0.0003, top: 0, hor: 0, sun: 1, hemi: 0.7, clouds: 0.3, rain: 0, sd: [-0.45, 0.5, 0.55], sc: 0xfff1d6, cc: 0xffffff, hc: 0xd6e6ff, nk: 0 }, enumerable: false, writable: true });
const DN_LEN = { day: 420, dusk: 150, night: 420, dawn: 150 }, DN_BLEND = 70;
function dnStart() {
  const b = WEATHER[S.weather] ? S.weather : 'clear'; if (b === 'cyc') return;
  DN.base = b; DN.on = true; DN.acc = 9;
  const day = WEATHER[b].night || b === 'dusk' || b === 'dawn' ? 'clear' : b;
  DN.ph = [[day, DN_LEN.day], ['dusk', DN_LEN.dusk], [WEATHER[b].dark ? 'dark' : 'night', DN_LEN.night], ['dawn', DN_LEN.dawn]];
  const off = { dusk: 1, night: 2, dark: 2, dawn: 3 }[b] || 0; DN.t = 0; for (let i = 0; i < off; i++) DN.t += DN.ph[i][1];
  S.weather = 'cyc'; DN.wT = 200 + Math.random() * 200; DN.b0 = b; dnTick(0, true);
}
function dnStop() { if (!DN.on && S.weather !== 'cyc') return; DN.on = false; if (S.weather === 'cyc') { S.weather = DN.base; applyConditions(); applyWeatherVisuals(); } }
const _dA = new THREE.Color(), _dB = new THREE.Color();
function dnTick(dt, force) {
  if (!DN.on) return;
  DN.t += dt; DN.acc += dt; if (DN.acc < 0.5 && !force) return; DN.acc = 0;
  // погода меняется по ходу боя: ясно → облачно → дождь/туман и обратно
  if (!force && DN.wT && DN.t > DN.wT) {
    DN.wT = DN.t + 240 + Math.random() * 240;
    const nxt = { clear: ['cloudy'], cloudy: ['clear', 'rain', 'fog'], rain: ['cloudy'], fog: ['cloudy', 'clear'] }[DN.base] || ['cloudy'];
    const nb = nxt[(Math.random() * nxt.length) | 0];
    if (WEATHER[nb] && nb !== DN.base) { DN.base = nb; DN.ph[0][0] = nb; if (HOOK.say) HOOK.say({ clear: 'Погода: прояснилось', cloudy: 'Погода: небо затягивает', rain: 'Погода: пошёл дождь — звук шагов глуше, видимость хуже', fog: 'Погода: наползает туман — дальность обзора падает' }[nb]); }
  }
  const tot = DN.ph.reduce((a, q) => a + q[1], 0); let t = DN.t % tot, i = 0; while (t > DN.ph[i][1]) { t -= DN.ph[i][1]; i++; }
  const A = WEATHER[DN.ph[i][0]], Bw = WEATHER[DN.ph[(i + 1) % 4][0]], L = DN.ph[i][1];
  const k = clamp((t - (L - DN_BLEND)) / DN_BLEND, 0, 1), m = k * k * (3 - 2 * k), w = WEATHER.cyc, base = WEATHER[DN.base];
  const col = (a, b) => _dA.setHex(a).lerp(_dB.setHex(b), m).getHex();
  const num = (a, b) => a + (b - a) * m;
  const sdA = A.sd || [-0.45, 0.5, 0.55], sdB = Bw.sd || [-0.45, 0.5, 0.55];
  w.top = col(A.top, Bw.top); w.hor = col(A.hor, Bw.hor); w.fog = num(A.fog, Bw.fog); w.sun = num(A.sun, Bw.sun); w.hemi = num(A.hemi, Bw.hemi);
  w.clouds = num(A.clouds, Bw.clouds); w.rain = base.rain; w.t = num(A.t, Bw.t); w.p = num(A.p, Bw.p); w.h = num(A.h, Bw.h);
  w.sd = [num(sdA[0], sdB[0]), num(sdA[1], sdB[1]), num(sdA[2], sdB[2])]; w.sc = col(A.sc || 0xfff1d6, Bw.sc || 0xfff1d6); w.cc = col(A.cc || 0xffffff, Bw.cc || 0xffffff);
  w.hc = col(A.sd ? 0xc9b8d0 : 0xd6e6ff, Bw.sd ? 0xc9b8d0 : 0xd6e6ff);
  const nA = A.dark ? 0.3 : A.night ? 1 : 0, nB = Bw.dark ? 0.3 : Bw.night ? 1 : 0; w.nk = num(nA, nB);
  const nt = (A.night ? 1 : 0) * (1 - m) + (Bw.night ? 1 : 0) * m; const was = !!w.night;
  w.night = nt >= 0.5 ? 1 : 0; w.dark = w.night && (m < 0.5 ? A.dark : Bw.dark) ? 1 : 0; w.name = m < 0.5 ? A.name : Bw.name;
  if (base.rain) w.sun *= 0.4;
  applyWeatherVisuals(); if (force || Math.random() < 0.1) applyConditions();
  if (was !== !!w.night && !force && HOOK.dayNight) HOOK.dayNight(!!w.night);
}
/* ---------------- приборы ночного видения ---------------- */
const VIS = { mode: 'off' };
function setVision(m) {
  VIS.mode = m; HOOK.vision = m;
  const w = WEATHER[S.weather] || {};
  const f = m === 'nvg' ? (w.dark ? 'brightness(4.4) contrast(1.2) grayscale(1) sepia(1) hue-rotate(58deg) saturate(3.2)' : 'brightness(3.4) contrast(1.15) grayscale(1) sepia(1) hue-rotate(58deg) saturate(3.2)') : m === 'thermal' ? 'grayscale(1) brightness(1.5) contrast(1.9)' : '';   // дневная цветокоррекция теперь в шейдерах — CSS-фильтр не нужен (он дорог на телефоне)
  $('gl').style.filter = f;
  // приборы видят больше глаза: поднимаем рассеянный свет сцены, иначе в кромешной тьме фильтру нечего усиливать
  const lift = m === 'thermal' ? 0.7 : m === 'nvg' && w.night ? 0.2 : 0;
  if (lift) { if (VIS.hemi0 == null) VIS.hemi0 = hemi.intensity; hemi.intensity = Math.max(VIS.hemi0, lift); }
  else if (VIS.hemi0 != null) { hemi.intensity = VIS.hemi0; VIS.hemi0 = null; }
  const b = $('bVision'); if (b) { b.classList.toggle('on', m !== 'off'); b.querySelector('span').textContent = m === 'nvg' ? 'ПНВ' : m === 'thermal' ? 'ТЕПЛО' : 'ОПТИКА'; }
  if (HOOK.onVision) HOOK.onVision(m);
}
/* ---------------- модель винтовки в руках ---------------- */
const rifleHolder = new THREE.Group();
camera.add(rifleHolder);
rifleHolder.position.set(0.16, -0.17, -0.32);
const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc070, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }));
/* материалы оружия в руках: металл с бликом, дерево, пластик; узор — matPatch */
const VM_ID = new Map();
[[4, [0x3a2a22, 0x2a1e18, 0x7a4a26, 0xb39a6c, 0x3a2a20, 0x6b4a30]],
 [11, [0x24221f, 0x26272a, 0x2b2c2a, 0x3d4a2c, 0x4b5636, 0x55633b, 0x4b5a35, 0x5f6b46, 0x3a3e32, 0x2b2d2a, 0x5b3326, 0x34352f, 0x2a2a28, 0x3a3c3a, 0x2f312f, 0x8f7d5a, 0x786848, 0x4d5a3a, 0x3f4a30, 0x5a5a48]]].forEach(([id, l]) => l.forEach((c) => VM_ID.set(c, id)));
const vmId = (c) => (VM_ID.has(c) ? VM_ID.get(c) : 3);
const VMATS = {};
function vmMat(c) {
  if (VMATS[c]) return VMATS[c];
  const id = vmId(c), m = new THREE.MeshPhongMaterial({ color: c, specular: id === 3 ? 0x6a6a66 : id === 4 ? 0x2c2218 : 0x2a2a2a, shininess: id === 3 ? 46 : id === 4 ? 24 : 18 });
  return (VMATS[c] = matPatch(m));
}
function vmTag(geo, c) { const n = geo.attributes.position.count; geo.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(vmId(c)), 1)); return geo; }
// набор построек детали: коробка, цилиндр вдоль z, выдавленный профиль (z, y) с фаской, полуцилиндр-крышка
function vmKit(g) {
  const add = (geo, c) => { const m = new THREE.Mesh(vmTag(geo, c), vmMat(c)); g.add(m); return m; };
  return {
    box: (w, h, d, c, x, y, z) => { const m = add(new THREE.BoxGeometry(w, h, d), c); m.position.set(x, y, z); return m; },
    cyl: (r1, r2, l, c, x, y, z, seg) => { const m = add(new THREE.CylinderGeometry(r1, r2, l, seg || 14), c); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m; },
    half: (r, l, c, x, y, z) => { const m = add(new THREE.CylinderGeometry(r, r, l, 14, 1, false, Math.PI / 2, Math.PI), c); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m; },
    ext: (pts, w, c, x, hole) => {
      const sh = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
      if (hole) { const h = new THREE.Path(); hole.forEach(([z, y], i) => (i ? h.lineTo(z, y) : h.moveTo(z, y))); sh.holes.push(h); }
      const b = Math.min(0.0035, w * 0.16), geo = new THREE.ExtrudeGeometry(sh, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.7, bevelSegments: 1, curveSegments: 4 });
      geo.rotateY(-Math.PI / 2); geo.translate((x || 0) + (w - 2 * b) / 2, 0, 0); return add(geo, c);
    },
    // группа-шарнир (магазин и т. п.): дети пересчитываются в её систему координат
    grp: (x, y, z, list) => { const q = new THREE.Group(); q.position.set(x, y, z); g.add(q); list.forEach((m) => { m.position.sub(q.position); q.add(m); }); return q; },
  };
}
const TRIT = new THREE.MeshBasicMaterial({ color: 0x8dff6e });
function tritDots(g, pts) { const q = new THREE.Group(); pts.forEach((p) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0017, 6, 4), TRIT); m.position.set(p[0], p[1], p[2]); q.add(m); }); q.visible = false; g.add(q); g.userData.trit = q; }
// склейка неподвижных деталей модели по материалам: десятки вызовов отрисовки → несколько
function mergeVM(g) {
  const by = new Map();
  g.children.slice().forEach((m) => { if (m.isMesh && m.geometry.attributes.aMat && m.material && !m.material.transparent) { if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(m); } });
  by.forEach((list, mat) => {
    if (list.length < 2) return;
    let n = 0; const gs = list.map((m) => { m.updateMatrix(); let q = m.geometry.clone().applyMatrix4(m.matrix); if (q.index) q = q.toNonIndexed(); n += q.attributes.position.count; return q; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), am = new Float32Array(n); let o = 0;
    for (const q of gs) { const c = q.attributes.position.count; pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3); am.set(q.attributes.aMat.array, o); o += c; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('aMat', new THREE.BufferAttribute(am, 1)); geo.computeBoundingSphere();
    list.forEach((m) => { g.remove(m); m.geometry.dispose(); });
    const mm = new THREE.Mesh(geo, mat); mm.renderOrder = list[0].renderOrder; g.add(mm);
  });
  return g;
}
// снайперские винтовки в натуральную величину: ствольная коробка, ложа/шасси, ствол, ДТК, магазин, открытые прицелы и планка под оптику
function buildRifle(look) {
  const g = new THREE.Group();
  const { box, cyl, half, ext, grp } = vmKit(g);
  const MET = 0x2a2c2d, MD = 0x1d1f20, BL = 0x161616;
  const U = g.userData; let BY = -0.058, L = 1.1;
  const akRear = () => {   // колодка и прорезь целика как у АК, линия прицеливания y = −0.018
    box(0.03, 0.016, 0.05, MET, 0, -0.03, -0.44); const lf = box(0.026, 0.004, 0.08, MET, 0, -0.02, -0.405); lf.rotation.x = -0.04;
    box(0.007, 0.009, 0.006, MD, -0.0055, -0.015, -0.37); box(0.007, 0.009, 0.006, MD, 0.0055, -0.015, -0.37);
  };
  const frontPost = (z, yBase, top) => {   // мушка в намушнике на основании от ствола
    ext([[z + 0.02, top - 0.026], [z - 0.02, top - 0.026], [z - 0.024, yBase], [z + 0.024, yBase]], 0.028, MET);
    box(0.004, 0.028, 0.012, MET, -0.011, top - 0.012, z); box(0.004, 0.028, 0.012, MET, 0.011, top - 0.012, z); box(0.003, 0.02, 0.004, 0x0b0b0b, 0, top - 0.01, z);
  };
  const flipUps = (zr, zf, top) => {   // откидные прицелы на планке: диоптр сзади, мушка спереди (складываются под оптику)
    const q = []; q.push(box(0.022, 0.012, 0.026, MD, 0, top - 0.022, zr));
    const ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0075, 0.0026, 6, 20), MD), vmMat(MD)); ring.position.set(0, top, zr); g.add(ring); q.push(ring);
    q.push(box(0.003, 0.012, 0.012, MD, -0.0105, top - 0.01, zr)); q.push(box(0.003, 0.012, 0.012, MD, 0.0105, top - 0.01, zr));
    q.push(box(0.02, 0.016, 0.03, MD, 0, top - 0.036, zf)); q.push(box(0.004, 0.026, 0.01, MD, -0.01, top - 0.012, zf)); q.push(box(0.004, 0.026, 0.01, MD, 0.01, top - 0.012, zf));
    q.push(box(0.003, 0.016, 0.004, 0x0b0b0b, 0, top - 0.008, zf));
    U.irons = grp(0, top, zr, q);
  };
  const akGrip = (c) => { ext([[-0.168, -0.1], [-0.13, -0.1], [-0.094, -0.208], [-0.106, -0.216], [-0.142, -0.214]], 0.034, c); };
  const guard = () => { box(0.012, 0.006, 0.072, MET, 0, -0.137, -0.205); box(0.012, 0.034, 0.006, MET, 0, -0.12, -0.239); box(0.006, 0.024, 0.01, MD, 0, -0.116, -0.192).rotation.x = 0.3; };
  const boltAct = (zb) => {   // затвор продольно-скользящий: рукоять справа
    const bb = cyl(0.0105, 0.0105, 0.05, 0x3a3b3a, 0, -0.045, zb + 0.02), arm = box(0.05, 0.008, 0.009, 0x3a3b3a, 0.028, -0.05, zb); arm.rotation.z = -0.35;
    const kn = new THREE.Mesh(vmTag(new THREE.SphereGeometry(0.0095, 10, 8), BL), vmMat(BL)); kn.position.set(0.055, -0.063, zb); g.add(kn);
    U.bolt = grp(0.03, -0.05, zb, [bb, arm, kn]);
  };
  const bipodFold = (z, y) => { box(0.04, 0.02, 0.03, MD, 0, y + 0.006, z); U.bip = [-1, 1].map((sd) => { const q = new THREE.Group(); q.position.set(sd * 0.016, y, z); g.add(q); const l = new THREE.Mesh(vmTag(new THREE.BoxGeometry(0.009, 0.009, 0.2), MD), vmMat(MD)); l.position.z = -0.1; q.add(l); q.userData.sd = sd; return q; }); };
  if (look === 'svd' || look === 'vss' || look === 'val') {
    const val = look === 'val', vss = look === 'vss' || val, W = 0x7a4a26, WD = 0x6b4a30;
    ext([[-0.112, -0.05], [-0.47, -0.05], [-0.47, -0.072], [-0.445, -0.104], [-0.15, -0.104], [-0.112, -0.092]], 0.048, MET);
    half(0.0236, 0.335, MET, 0, -0.05, -0.29);
    for (let i = 0; i < 4; i++) box(0.0485, 0.003, 0.004, 0x18191a, 0, -0.05, -0.16 - i * 0.08);
    box(0.0025, 0.019, 0.075, 0x070707, 0.0245, -0.066, -0.33);
    const ch = box(0.03, 0.011, 0.014, MET, 0.034, -0.066, -0.372), kn = cyl(0.008, 0.008, 0.014, MET, 0.05, -0.066, -0.372);
    U.bolt = grp(0.034, -0.066, -0.372, [ch, kn]);
    box(0.0025, 0.014, 0.12, MET, 0.0255, -0.06, -0.2).rotation.x = 0.06;
    box(0.006, 0.055, 0.12, MD, -0.0265, -0.075, -0.3);   // боковая планка «ласточкин хвост»
    akRear(); guard();
    if (val) {   // «Вал»: пистолетная рукоять и складной рамочный приклад
      ext([[-0.168, -0.1], [-0.13, -0.1], [-0.094, -0.208], [-0.106, -0.216], [-0.142, -0.214]], 0.034, 0x24221f);
      box(0.044, 0.045, 0.03, MET, 0, -0.075, -0.1); cyl(0.0065, 0.0065, 0.24, MET, 0, -0.062, 0.03); cyl(0.0065, 0.0065, 0.22, MET, 0, -0.1, 0.04).rotation.x = Math.PI / 2 + 0.26;
      ext([[0.135, -0.05], [0.15, -0.05], [0.156, -0.175], [0.141, -0.175]], 0.036, 0x24221f);
    }
    // скелетный приклад с отверстием под большой палец (рукоять — его передняя стойка)
    if (!val) { const bt = vss ? 0.2 : 0.25;
    ext([[-0.112, -0.07], [0.02, -0.07], [0.07, -0.06], [bt, -0.062], [bt + 0.006, -0.215], [-0.1, -0.212], [-0.142, -0.2], [-0.168, -0.1], [-0.112, -0.092]], 0.042, W, 0,
      [[-0.09, -0.095], [bt - 0.04, -0.092], [bt - 0.04, -0.18], [-0.06, -0.185], [-0.08, -0.16]]);
    box(0.044, 0.15, 0.012, 0x151515, 0, -0.138, bt + 0.01); }
    if (!vss) box(0.03, 0.02, 0.12, 0x4a3524, -0.026, -0.064, 0.08);   // щека
    if (vss) {
      ext([[-0.47, -0.048], [-0.62, -0.048], [-0.62, -0.092], [-0.47, -0.096]], 0.05, val ? 0x24221f : WD);
      cyl(0.023, 0.023, 0.42, MD, 0, BY, -0.68, 18); cyl(0.0245, 0.0245, 0.012, MET, 0, BY, -0.885, 18); cyl(0.006, 0.006, 0.003, 0x030303, 0, BY, -0.892);
      for (let i = 0; i < 5; i++) box(0.0495, 0.003, 0.006, 0x101010, 0, BY, -0.74 - i * 0.025);
      frontPost(-0.82, BY + 0.02, -0.018); L = 0.89;
      U.mag = grp(0, -0.104, -0.3, [ext(val ? [[-0.27, -0.1], [-0.335, -0.1], [-0.365, -0.235], [-0.302, -0.248]] : [[-0.27, -0.1], [-0.335, -0.1], [-0.345, -0.18], [-0.282, -0.185]], 0.026, 0x1e1f20)]);
    } else {
      L = 1.24;
      ext([[-0.47, -0.046], [-0.75, -0.046], [-0.75, -0.094], [-0.47, -0.1]], 0.056, WD);
      for (let i = 0; i < 4; i++) box(0.057, 0.008, 0.02, 0x140e0a, 0, -0.07, -0.52 - i * 0.06);
      cyl(0.011, 0.011, 0.36, MET, 0, -0.031, -0.62); box(0.03, 0.04, 0.036, MET, 0, -0.042, -0.8);
      cyl(0.0098, 0.0098, L - 0.52, MD, 0, BY, -(0.47 + L - 0.1) / 2);
      frontPost(-(L - 0.1), BY + 0.012, -0.018);
      cyl(0.0135, 0.0135, 0.08, MET, 0, BY, -(L - 0.04)); for (let i = 0; i < 4; i++) box(0.0285, 0.004, 0.014, 0x070707, 0, BY + (i % 2 ? 0.006 : -0.006), -(L - 0.03 - (i >> 1) * 0.03));
      U.mag = grp(0, -0.104, -0.3, [ext([[-0.268, -0.1], [-0.338, -0.1], [-0.356, -0.198], [-0.29, -0.205]], 0.028, 0x1e1f20)]);
    }
    U.sight = { y: -0.018, rail: new V3(0, -0.026, -0.25), side: true };
    tritDots(g, [[0, -0.0185, vss ? -0.822 : -(L - 0.102)], [-0.008, -0.016, -0.368], [0.008, -0.016, -0.368]]);
    U.muzzle = new V3(0, BY, -L - 0.005);
  } else if (look === 'sv98' || look === 'm24' || look === 'awm') {
    const C = { sv98: [0x2b2d2a, 1.2, 0], m24: [0x4b5a35, 1.17, 0], awm: [0x5f6b46, 1.2, 1] }[look], SC = C[0]; L = C[1];
    cyl(0.021, 0.021, 0.26, 0x2a2b2a, 0, -0.045, -0.23, 16);           // ствольная коробка
    box(0.022, 0.009, 0.27, MD, 0, -0.0205, -0.225); for (let i = 0; i < 10; i++) box(0.0232, 0.004, 0.007, BL, 0, -0.017, -0.105 - i * 0.026);
    box(0.0025, 0.016, 0.06, 0x070707, 0.021, -0.045, -0.16);
    boltAct(-0.1);
    const top = -0.045, pts = [[-0.66, top], [-0.36, top], [-0.34, -0.06], [-0.1, -0.06], [-0.07, -0.048], [0.27, -0.053], [0.276, -0.205], [0.15, -0.19], [-0.108, -0.128], [-0.103, -0.205], [-0.147, -0.208], [-0.175, -0.11], [-0.34, -0.104], [-0.62, -0.09], [-0.66, -0.075]];
    ext(pts, look === 'm24' ? 0.052 : 0.05, SC, 0, C[2] ? [[-0.09, -0.07], [0.15, -0.072], [0.15, -0.16], [-0.08, -0.13]] : null);
    box(0.05, 0.15, 0.014, 0x111111, 0, -0.13, 0.282);
    if (look === 'sv98') { box(0.036, 0.024, 0.14, 0x1f201f, 0, -0.041, 0.13); cyl(0.004, 0.004, 0.04, MET, 0, -0.065, 0.1).rotation.x = 0; }
    guard();
    U.mag = grp(0, -0.1, -0.29, [box(0.034, look === 'm24' ? 0.012 : 0.06, 0.09, look === 'm24' ? MET : 0x1c1c1c, 0, look === 'm24' ? -0.108 : -0.125, -0.29)]);
    cyl(0.013, 0.0115, L - 0.36, BL, 0, BY + 0.012, -(0.36 + L) / 2);
    if (look === 'awm') { cyl(0.019, 0.019, 0.07, MD, 0, BY + 0.012, -L + 0.03); for (let i = 0; i < 3; i++) box(0.04, 0.006, 0.01, 0x070707, 0, BY + 0.012, -L + 0.015 + i * 0.02); }
    else if (look === 'sv98') cyl(0.016, 0.016, 0.05, MD, 0, BY + 0.012, -L + 0.02);
    bipodFold(-0.6, -0.1);
    flipUps(-0.1, -(L - 0.08), 0.0);
    U.sight = { y: 0.0, rail: new V3(0, -0.016, -0.22) };
    tritDots(g, [[0, -0.0005, -(L - 0.08)]]);
    BY += 0.012; U.muzzle = new V3(0, BY, -L - 0.005);
  } else if (look === 't5000') {
    L = 1.2; const TAN = 0xb39a6c, AL = 0x2a2a27;
    cyl(0.021, 0.021, 0.26, AL, 0, -0.045, -0.23, 16); box(0.022, 0.009, 0.62, MD, 0, -0.0205, -0.4);
    for (let i = 0; i < 22; i++) box(0.0232, 0.004, 0.007, BL, 0, -0.017, -0.105 - i * 0.026);
    boltAct(-0.1);
    ext([[-0.36, -0.062], [-0.08, -0.062], [-0.08, -0.1], [-0.36, -0.1]], 0.05, AL);   // шасси
    cyl(0.03, 0.03, 0.4, TAN, 0, BY + 0.01, -0.56, 8); for (let i = 0; i < 6; i++) box(0.062, 0.012, 0.03, 0x1e1e1c, 0, BY + 0.01, -0.42 - i * 0.055);
    ext([[-0.158, -0.1], [-0.124, -0.1], [-0.094, -0.2], [-0.104, -0.208], [-0.132, -0.206]], 0.032, 0x26272a);
    guard();
    cyl(0.012, 0.012, 0.2, AL, 0, -0.075, 0.03); ext([[0.08, -0.05], [0.27, -0.055], [0.276, -0.2], [0.24, -0.2], [0.24, -0.09], [0.08, -0.09]], 0.04, TAN);   // складной приклад
    box(0.048, 0.15, 0.014, 0x111111, 0, -0.128, 0.282); box(0.036, 0.022, 0.12, 0x1f201f, 0, -0.04, 0.17);
    U.mag = grp(0, -0.1, -0.29, [box(0.032, 0.07, 0.085, 0x222222, 0, -0.13, -0.29)]);
    cyl(0.0125, 0.0115, L - 0.76, BL, 0, BY + 0.01, -(0.76 + L) / 2); cyl(0.018, 0.018, 0.07, MD, 0, BY + 0.01, -L + 0.03);
    for (let i = 0; i < 3; i++) box(0.038, 0.006, 0.01, 0x070707, 0, BY + 0.01, -L + 0.015 + i * 0.02);
    bipodFold(-0.66, -0.098);
    flipUps(-0.1, -0.7, 0.0);
    U.sight = { y: 0.0, rail: new V3(0, -0.016, -0.22) };
    tritDots(g, [[0, -0.0005, -0.7]]); BY += 0.01; U.muzzle = new V3(0, BY, -L - 0.005);
  } else if (look === 'm107') {
    L = 1.42; const AL = 0x3a3c3a, PO = 0x2f312f;
    ext([[-0.06, -0.03], [-0.62, -0.03], [-0.62, -0.09], [-0.06, -0.09]], 0.07, AL);           // верхняя коробка
    box(0.024, 0.01, 0.56, MD, 0, -0.022, -0.34); for (let i = 0; i < 20; i++) box(0.0254, 0.004, 0.008, BL, 0, -0.018, -0.08 - i * 0.027);
    ext([[-0.06, -0.09], [-0.36, -0.09], [-0.36, -0.12], [-0.1, -0.12]], 0.064, PO);
    ext([[-0.168, -0.12], [-0.132, -0.12], [-0.1, -0.215], [-0.112, -0.222], [-0.142, -0.22]], 0.034, 0x26272a); guard();
    ext([[-0.06, -0.04], [0.3, -0.05], [0.306, -0.215], [0.2, -0.2], [0.02, -0.12], [-0.06, -0.12]], 0.06, PO);
    box(0.06, 0.17, 0.016, 0x111111, 0, -0.13, 0.31);
    for (let i = 0; i < 6; i++) box(0.072, 0.012, 0.022, 0x161616, 0, -0.07, -0.42 - i * 0.03);
    const ch = box(0.03, 0.02, 0.03, MD, 0.045, -0.06, -0.15); U.bolt = grp(0.045, -0.06, -0.15, [ch]);
    U.mag = grp(0, -0.12, -0.3, [box(0.05, 0.11, 0.1, 0x2a2a2a, 0, -0.17, -0.3)]);
    cyl(0.016, 0.015, L - 0.62, BL, 0, -0.06, -(0.62 + L) / 2);
    box(0.09, 0.05, 0.11, MD, 0, -0.06, -L + 0.04); box(0.092, 0.036, 0.014, 0x070707, 0, -0.06, -L + 0.02); box(0.092, 0.036, 0.014, 0x070707, 0, -0.06, -L + 0.06);
    bipodFold(-0.6, -0.11);
    flipUps(-0.1, -0.58, 0.0);
    U.sight = { y: 0.0, rail: new V3(0, -0.017, -0.24) }; tritDots(g, [[0, -0.0005, -0.58]]); BY = -0.06; U.muzzle = new V3(0, BY, -L - 0.01);
  } else {   // ksvk: компоновка булл-пап — рукоять впереди магазина, щека на ствольной коробке
    L = 1.2; const PO = 0x3a3e32;
    ext([[0.3, -0.035], [-0.36, -0.035], [-0.36, -0.115], [0.22, -0.115], [0.3, -0.2], [0.33, -0.2], [0.33, -0.05]], 0.064, PO);
    box(0.06, 0.17, 0.016, 0x111111, 0, -0.12, 0.335);
    box(0.024, 0.01, 0.4, MD, 0, -0.027, -0.12); box(0.04, 0.02, 0.18, 0x2a2b28, 0, -0.022, 0.15);
    akGrip(0x2a2b28); guard();
    const ch = box(0.012, 0.02, 0.05, MD, 0.04, -0.06, 0.02); U.bolt = grp(0.04, -0.06, 0.02, [ch]);
    U.mag = grp(0, -0.115, 0.05, [box(0.05, 0.08, 0.11, 0x222222, 0, -0.15, 0.05)]);
    cyl(0.017, 0.016, L - 0.36, BL, 0, -0.07, -(0.36 + L) / 2);
    box(0.08, 0.05, 0.12, MD, 0, -0.07, -L + 0.04); box(0.082, 0.036, 0.014, 0x070707, 0, -0.07, -L + 0.02);
    bipodFold(-0.5, -0.12);
    flipUps(-0.1, -0.33, 0.0);
    U.sight = { y: 0.0, rail: new V3(0, -0.022, -0.15) }; tritDots(g, [[0, -0.0005, -0.33]]); BY = -0.07; U.muzzle = new V3(0, BY, -L - 0.01);
  }
  return mergeVM(g);
}
function buildIron(look) {
  const g = new THREE.Group();
  const { box, cyl, half, ext, grp } = vmKit(g);
  const BLK = 0x1d1f20, DARK = 0x262422;
  if (look === 'ak' || look === 'akm' || look === 'rpk' || look === 'akgp' || look === 'saiga') {
    // АК-74М / РПК-16 (и АК с ГП-25, «Сайга-12» на той же коробке): штампованная коробка, складной пластиковый приклад, «сливовый» магазин или барабан
    const rp = look === 'rpk', sg = look === 'saiga', L = rp ? 0.99 : sg ? 0.9 : 0.87, MET = 0x2a2c2d, MD = 0x1d1f20, km = look === 'akm', POLY = 0x24221f, WOOD = km ? 0x7a4a26 : POLY, MAG = rp || sg ? 0x26272a : km ? 0x2f3133 : 0x5b3326, BY = -0.058;
    ext([[-0.112, -0.05], [-0.47, -0.05], [-0.47, -0.072], [-0.445, -0.104], [-0.15, -0.104], [-0.112, -0.092]], 0.048, MET);   // ствольная коробка
    half(0.0236, 0.335, MET, 0, -0.05, -0.29);                                                     // крышка
    for (let i = 0; i < 5; i++) box(0.0485, 0.003, 0.004, 0x18191a, 0, -0.05, -0.15 - i * 0.065);   // рёбра крышки
    box(0.05, 0.05, 0.03, MET, 0, -0.072, -0.105);                                                 // шарнир приклада
    ext([[-0.1, -0.056], [0.125, -0.07], [0.133, -0.078], [0.135, -0.18], [0.122, -0.186], [0.04, -0.152], [-0.03, -0.122], [-0.1, -0.1]], 0.042, WOOD);   // приклад
    box(0.046, 0.112, 0.014, 0x151515, 0, -0.128, 0.137);                                         // затыльник
    ext([[-0.168, -0.1], [-0.13, -0.1], [-0.094, -0.208], [-0.106, -0.216], [-0.142, -0.214]], 0.034, POLY);   // пистолетная рукоять
    box(0.012, 0.006, 0.072, MET, 0, -0.137, -0.205); box(0.012, 0.034, 0.006, MET, 0, -0.12, -0.239);         // спусковая скоба
    box(0.006, 0.024, 0.01, MD, 0, -0.116, -0.192).rotation.x = 0.3;                              // крючок
    box(0.0025, 0.014, 0.13, MET, 0.0255, -0.06, -0.2).rotation.x = 0.06;                          // переводчик
    box(0.0025, 0.019, 0.075, 0x070707, 0.0245, -0.066, -0.33);                                     // окно выброса
    const ch = box(0.03, 0.011, 0.014, MET, 0.034, -0.066, -0.372), kn = cyl(0.008, 0.008, 0.014, MET, 0.05, -0.066, -0.372);   // рукоятка затворной рамы
    g.userData.bolt = grp(0.034, -0.066, -0.372, [ch, kn]);
    box(0.03, 0.016, 0.05, MET, 0, -0.03, -0.44); const lf = box(0.026, 0.004, 0.08, MET, 0, -0.02, -0.405); lf.rotation.x = -0.04;   // колодка и планка целика
    box(0.007, 0.009, 0.006, MD, -0.0055, -0.015, -0.37); box(0.007, 0.009, 0.006, MD, 0.0055, -0.015, -0.37);   // прорезь
    if (sg) {
      const mg = box(0.034, 0.16, 0.085, MAG, 0, -0.18, -0.31); mg.rotation.x = 0.12;   // прямой коробчатый магазин на 8 патронов
      g.userData.mag = grp(0, -0.104, -0.3, [mg]);
    } else if (rp) {
      const d = cyl(0.078, 0.078, 0.066, MAG, 0, -0.205, -0.3, 26); d.rotation.set(0, 0, Math.PI / 2);
      const nk = box(0.03, 0.075, 0.062, MAG, 0, -0.13, -0.3), cap = cyl(0.03, 0.03, 0.072, 0x1a1a1a, 0, -0.205, -0.3, 12); cap.rotation.set(0, 0, Math.PI / 2);
      g.userData.mag = grp(0, -0.104, -0.3, [d, nk, cap]);
    } else {
      const mg = ext([[-0.335, -0.1], [-0.349, -0.15], [-0.371, -0.196], [-0.402, -0.236], [-0.347, -0.264], [-0.314, -0.224], [-0.292, -0.178], [-0.277, -0.132], [-0.272, -0.1]], 0.03, MAG);
      const rb = ext([[-0.343, -0.205], [-0.36, -0.235], [-0.352, -0.24], [-0.336, -0.212]], 0.033, MAG);   // ребро-упор
      g.userData.mag = grp(0, -0.104, -0.3, [mg, rb]);
    }
    box(0.01, 0.012, 0.016, MET, 0, -0.11, -0.262);                                                // защёлка магазина
    ext([[-0.47, -0.05], [-0.672, -0.05], [-0.678, -0.068], [-0.664, -0.094], [-0.484, -0.094], [-0.47, -0.084]], 0.054, WOOD);   // цевьё
    for (const y of [-0.064, -0.08]) box(0.0558, 0.004, 0.16, 0x121212, 0, y, -0.575);
    half(0.02, 0.17, WOOD, 0, -0.035, -0.56);                                                      // накладка газовой трубки
    cyl(0.011, 0.011, 0.075, MET, 0, -0.031, -0.683);                                              // газовая трубка
    box(0.03, 0.042, 0.036, MET, 0, -0.042, -0.735);                                               // газовая камора
    cyl(0.0098, 0.0098, L - 0.54, MD, 0, BY, -(0.47 + L - 0.07) / 2);                              // ствол
    cyl(0.0028, 0.0028, 0.13, 0x6f6d66, 0, BY - 0.016, -0.735);                                    // шомпол
    const fs = -(L - 0.08);
    ext([[fs + 0.018, -0.045], [fs - 0.016, -0.045], [fs - 0.02, -0.072], [fs + 0.022, -0.072]], 0.03, MET);   // основание мушки
    box(0.004, 0.03, 0.012, MET, -0.011, -0.031, fs); box(0.004, 0.03, 0.012, MET, 0.011, -0.031, fs); box(0.003, 0.022, 0.004, 0x0b0b0b, 0, -0.029, fs);
    if (km) { ext([[-(L - 0.045), BY + 0.012], [-(L - 0.045), BY - 0.012], [-L, BY - 0.012], [-(L - 0.018), BY + 0.012]], 0.024, MET); for (let i = 0; i < 4; i++) box(0.0315, 0.12, 0.0035, 0x1f2122, 0, -0.17, -0.302 - i * 0.017).rotation.x = -0.2; }   // косой срез компенсатора, рёбра магазина
    else { cyl(0.0135, 0.0135, 0.07, MET, 0, BY, -(L - 0.035));                                    // ДТК
    for (const z of [-(L - 0.05), -(L - 0.025)]) box(0.0285, 0.006, 0.01, 0x070707, 0, BY, z); }
    cyl(0.0055, 0.0055, 0.003, 0x030303, 0, BY, -L - 0.001);
    if (rp) [-1, 1].forEach((sd) => { const l = box(0.008, 0.21, 0.008, MD, sd * 0.016, BY - 0.02, -(L - 0.2)); l.rotation.x = -1.47; });
    if (look === 'akgp') {   // ГП-25 под цевьём: ствол, корпус со спуском, прицельная планка слева
      cyl(0.021, 0.021, 0.21, 0x26282a, 0, -0.112, -0.6); cyl(0.0125, 0.0125, 0.003, 0x050505, 0, -0.112, -0.706);
      box(0.044, 0.05, 0.1, 0x2a2c2d, 0, -0.118, -0.46); ext([[-0.43, -0.14], [-0.405, -0.14], [-0.395, -0.205], [-0.425, -0.205]], 0.03, POLY);
      box(0.006, 0.03, 0.04, 0x1d1f20, -0.03, -0.085, -0.47);
    }
    if (sg) { box(0.05, 0.012, 0.05, MET, 0, -0.084, -(L - 0.03)); }   // дульная насадка «Сайги»
    g.userData.muzzle = new V3(0, BY, -L - 0.005);
    g.userData.sight = { y: -0.018, rail: new V3(0, -0.026, -0.27), side: true }; tritDots(g, [[0, -0.0185, fs - 0.002], [-0.008, -0.016, -0.368], [0.008, -0.016, -0.368]]);
  } else if (look === 'pkm') {
    const L = 1.0, PO = 0x2a2a28;
    box(0.06, 0.07, 0.36, BLK, 0, -0.078, -0.3); box(0.058, 0.016, 0.34, 0x222322, 0, -0.036, -0.3);   // коробка, крышка ствольной коробки
    ext([[-0.12, -0.06], [0.14, -0.08], [0.15, -0.2], [0.12, -0.2], [0.05, -0.12], [-0.12, -0.105]], 0.044, PO);   // рамочный приклад
    ext([[-0.165, -0.11], [-0.13, -0.11], [-0.098, -0.21], [-0.142, -0.215]], 0.034, PO);
    cyl(0.013, 0.013, L - 0.45, BLK, 0, -0.06, -0.45 - (L - 0.45) / 2);
    for (let i = 0; i < 6; i++) box(0.03, 0.004, 0.012, 0x101010, 0, -0.046, -0.52 - i * 0.05);
    box(0.03, 0.032, 0.05, DARK, 0, -0.045, -0.62); cyl(0.016, 0.016, 0.06, BLK, 0, -0.06, -L + 0.02);
    box(0.026, 0.03, 0.03, BLK, 0, -0.03, -L + 0.06); box(0.003, 0.018, 0.004, 0x111111, 0, -0.024, -L + 0.06);
    box(0.026, 0.014, 0.03, BLK, 0, -0.022, -0.24); box(0.0075, 0.009, 0.006, BLK, -0.0052, -0.011, -0.24); box(0.0075, 0.009, 0.006, BLK, 0.0052, -0.011, -0.24);
    const bx = box(0.09, 0.11, 0.12, 0x3d4a2c, 0.02, -0.15, -0.26), bl = box(0.02, 0.03, 0.1, 0xb08a40, -0.035, -0.09, -0.26); bl.rotation.z = 0.4;
    g.userData.mag = grp(0.02, -0.1, -0.26, [bx, bl]);
    const ch = box(0.012, 0.022, 0.04, 0x2a2a28, 0.036, -0.07, -0.34); g.userData.bolt = grp(0.036, -0.07, -0.34, [ch]);
    [-1, 1].forEach((sd) => { const l = box(0.01, 0.2, 0.01, BLK, sd * 0.02, -0.07, -0.78); l.rotation.x = -1.3; });
    g.userData.muzzle = new V3(0, -0.06, -L - 0.02);
    g.userData.sight = { y: -0.015 }; tritDots(g, [[0, -0.0155, -L + 0.058], [-0.0075, -0.0085, -0.238], [0.0075, -0.0085, -0.238]]);
  } else if (look === 'm4' || look === 'm16' || look === 'hk416') {
    // M4A1: плоский верх с планкой, раздельные верх/низ коробки, буферная трубка, дырчатый приклад
    const AL = 0x2e3030, PO = 0x26272a, MD = 0x1c1e1f, BY = -0.064, m16 = look === 'm16', hk = look === 'hk416', Z = m16 ? -0.09 : 0;
    ext([[-0.118, -0.05], [-0.4, -0.05], [-0.4, -0.088], [-0.118, -0.088]], 0.046, AL);
    box(0.022, 0.01, 0.29, AL, 0, -0.044, -0.26); for (let i = 0; i < 9; i++) box(0.0228, 0.004, 0.008, 0x151515, 0, -0.04, -0.13 - i * 0.031);
    ext([[-0.12, -0.088], [-0.36, -0.088], [-0.36, -0.1], [-0.335, -0.128], [-0.262, -0.128], [-0.25, -0.105], [-0.17, -0.105], [-0.135, -0.098]], 0.044, AL);
    cyl(0.0155, 0.0155, 0.22, MD, 0, -0.072, -0.01);
    if (m16) { ext([[-0.1, -0.056], [0.14, -0.06], [0.15, -0.066], [0.152, -0.188], [0.138, -0.19], [0.0, -0.122], [-0.1, -0.1]], 0.04, PO); box(0.042, 0.128, 0.012, 0x141414, 0, -0.126, 0.156); }   // постоянный приклад A2
    else { ext(hk ? [[-0.03, -0.05], [0.1, -0.05], [0.116, -0.06], [0.12, -0.18], [0.098, -0.182], [0.08, -0.13], [0.0, -0.112], [-0.03, -0.1]] : [[-0.03, -0.058], [0.1, -0.058], [0.118, -0.07], [0.12, -0.165], [0.1, -0.17], [0.07, -0.15], [0.02, -0.108], [-0.03, -0.095]], hk ? 0.05 : 0.042, PO);
    box(0.044, 0.11, 0.012, 0x141414, 0, -0.114, 0.124); }
    ext([[-0.158, -0.105], [-0.124, -0.105], [-0.094, -0.2], [-0.104, -0.208], [-0.132, -0.206]], 0.03, PO);
    box(0.012, 0.005, 0.085, AL, 0, -0.132, -0.205); box(0.006, 0.022, 0.01, MD, 0, -0.114, -0.19).rotation.x = 0.25;
    box(0.0025, 0.02, 0.07, 0x080808, 0.0235, -0.068, -0.28);                                      // окно выброса
    const fa = cyl(0.007, 0.007, 0.03, AL, 0.028, -0.062, -0.15); fa.rotation.set(0.6, 0, 0);       // досылатель
    const ch = box(0.042, 0.008, 0.022, MD, 0, -0.052, -0.11); g.userData.bolt = grp(0, -0.052, -0.11, [ch]);   // рукоять заряжания
    const mg = ext([[-0.33, -0.12], [-0.334, -0.18], [-0.343, -0.245], [-0.282, -0.25], [-0.272, -0.185], [-0.266, -0.12]], 0.026, 0x34352f);
    const bp = box(0.03, 0.01, 0.066, 0x26272a, 0, -0.252, -0.31); bp.rotation.x = -0.08;
    g.userData.mag = grp(0, -0.12, -0.298, [mg, bp]);
    if (hk) {   // HK416: четырёхсторонняя планка, складная мушка на ней, газовый поршень
      box(0.05, 0.052, 0.26, AL, 0, -0.066, -0.532); box(0.022, 0.01, 0.26, AL, 0, -0.044, -0.532);
      for (let i = 0; i < 9; i++) { box(0.0228, 0.004, 0.008, 0x151515, 0, -0.04, -0.42 - i * 0.028); box(0.056, 0.02, 0.008, 0x1a1b1b, 0, -0.066, -0.42 - i * 0.028); box(0.02, 0.058, 0.008, 0x1a1b1b, 0, -0.067, -0.42 - i * 0.028); }
      cyl(0.0095, 0.0095, 0.25, MD, 0, BY, -0.79); box(0.022, 0.03, 0.03, MD, 0, -0.054, -0.68);
      box(0.02, 0.012, 0.024, MD, 0, -0.034, -0.645); box(0.004, 0.026, 0.01, MD, -0.01, -0.022, -0.645); box(0.004, 0.026, 0.01, MD, 0.01, -0.022, -0.645); box(0.003, 0.016, 0.004, 0x0d0d0d, 0, -0.024, -0.645);
      cyl(0.0115, 0.0115, 0.055, MD, 0, BY, -0.935); for (const a of [0, 1]) box(0.0235, 0.004, 0.03, 0x070707, 0, BY + (a ? 0.004 : -0.004), -0.94);
    } else {
      const HL = m16 ? 0.31 : 0.22;
      cyl(0.027, 0.027, HL, PO, 0, BY, -0.402 - HL / 2, m16 ? 14 : 10);
      for (let i = 0; i < HL / 0.0275; i++) cyl(0.0285, 0.0285, 0.008, 0x1a1a1a, 0, BY, -0.42 - i * 0.026, m16 ? 14 : 10);
      cyl(0.031, 0.031, 0.012, AL, 0, BY, -0.398); cyl(0.028, 0.028, 0.012, AL, 0, BY, -0.625 + Z);
      cyl(0.0085, 0.0085, m16 ? 0.35 : 0.3, MD, 0, BY, m16 ? -0.885 : -0.77);
      ext([[-0.648 + Z, -0.055], [-0.68 + Z, -0.055], [-0.68 + Z, -0.074], [-0.648 + Z, -0.074]], 0.03, MD);
      ext([[-0.652 + Z, -0.055], [-0.676 + Z, -0.055], [-0.668 + Z, -0.012], [-0.658 + Z, -0.012]], 0.014, MD);
      box(0.004, 0.03, 0.01, MD, -0.01, -0.022, -0.663 + Z); box(0.004, 0.03, 0.01, MD, 0.01, -0.022, -0.663 + Z); box(0.003, 0.016, 0.004, 0x0d0d0d, 0, -0.024, -0.663 + Z);
      const zm = m16 ? -1.075 : -0.935; cyl(0.011, 0.011, 0.05, MD, 0, BY, zm); for (const a of [0, 1]) box(0.0225, 0.004, 0.026, 0x070707, 0, BY + (a ? 0.004 : -0.004), zm - 0.005);
    }
    const bb = box(0.022, 0.022, 0.03, AL, 0, -0.03, -0.15);
    const ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0075, 0.0026, 6, 20), MD), vmMat(MD)); ring.position.set(0, -0.016, -0.15); g.add(ring);
    g.userData.buis = grp(0, -0.03, -0.15, [bb, ring]);
    g.userData.muzzle = new V3(0, BY, m16 ? -1.105 : -0.965);
    g.userData.sight = { y: -0.016, rail: new V3(0, -0.039, -0.275) }; tritDots(g, [[0, -0.0165, (hk ? -0.647 : -0.665) + Z]]);
  } else if (look === 'ak12') {
    // АК-12: планка на крышке и цевье, диоптр, регулируемый приклад, щелевой ДТК
    const MET = 0x2a2c2d, MD = 0x1d1f20, PO = 0x24221f, BY = -0.058, L = 0.9;
    ext([[-0.112, -0.05], [-0.47, -0.05], [-0.47, -0.072], [-0.445, -0.104], [-0.15, -0.104], [-0.112, -0.092]], 0.048, MET);
    ext([[-0.112, -0.05], [-0.45, -0.05], [-0.45, -0.034], [-0.43, -0.03], [-0.125, -0.03], [-0.112, -0.036]], 0.042, MET);
    box(0.022, 0.009, 0.33, MD, 0, -0.026, -0.29); for (let i = 0; i < 12; i++) box(0.0232, 0.004, 0.008, 0x121212, 0, -0.022, -0.14 - i * 0.027);
    cyl(0.0145, 0.0145, 0.18, MD, 0, -0.07, -0.02);
    ext([[-0.02, -0.054], [0.1, -0.054], [0.122, -0.064], [0.128, -0.186], [0.104, -0.188], [0.08, -0.128], [0.0, -0.106], [-0.02, -0.092]], 0.044, PO); box(0.046, 0.128, 0.012, 0x151515, 0, -0.122, 0.13);
    ext([[-0.168, -0.1], [-0.128, -0.1], [-0.09, -0.206], [-0.102, -0.216], [-0.142, -0.214]], 0.035, PO);
    box(0.012, 0.006, 0.072, MET, 0, -0.137, -0.205); box(0.012, 0.034, 0.006, MET, 0, -0.12, -0.239); box(0.006, 0.024, 0.01, MD, 0, -0.116, -0.192).rotation.x = 0.3;
    box(0.0025, 0.014, 0.13, MET, 0.0255, -0.06, -0.2).rotation.x = 0.06; box(0.0025, 0.019, 0.075, 0x070707, 0.0245, -0.066, -0.33);
    const ch = box(0.03, 0.011, 0.014, MET, 0.034, -0.066, -0.372), kn = cyl(0.008, 0.008, 0.014, MET, 0.05, -0.066, -0.372); g.userData.bolt = grp(0.034, -0.066, -0.372, [ch, kn]);
    const mg = ext([[-0.335, -0.1], [-0.349, -0.15], [-0.371, -0.196], [-0.402, -0.236], [-0.347, -0.264], [-0.314, -0.224], [-0.292, -0.178], [-0.277, -0.132], [-0.272, -0.1]], 0.031, 0x26272a), wn = box(0.0325, 0.05, 0.012, 0x4a4338, 0, -0.17, -0.325); wn.rotation.x = -0.32;
    g.userData.mag = grp(0, -0.104, -0.3, [mg, wn]);
    ext([[-0.47, -0.034], [-0.705, -0.034], [-0.712, -0.05], [-0.7, -0.092], [-0.484, -0.096], [-0.47, -0.086]], 0.052, PO);
    box(0.022, 0.009, 0.235, MD, 0, -0.03, -0.588); for (let i = 0; i < 8; i++) box(0.0232, 0.004, 0.008, 0x121212, 0, -0.026, -0.49 - i * 0.028);
    for (let i = 0; i < 5; i++) box(0.0535, 0.012, 0.024, 0x141311, 0, -0.056, -0.51 - i * 0.042);
    box(0.02, 0.006, 0.2, MD, 0, -0.097, -0.59);
    box(0.028, 0.036, 0.036, MET, 0, -0.045, -0.735); cyl(0.0095, 0.0095, L - 0.72, MD, 0, BY, -(0.71 + L - 0.06) / 2);
    ext([[-0.762, -0.045], [-0.796, -0.045], [-0.8, -0.072], [-0.758, -0.072]], 0.026, MET); box(0.014, 0.022, 0.014, MET, 0, -0.036, -0.78);
    box(0.004, 0.026, 0.012, MET, -0.0105, -0.016, -0.78); box(0.004, 0.026, 0.012, MET, 0.0105, -0.016, -0.78); box(0.003, 0.018, 0.004, 0x0b0b0b, 0, -0.015, -0.78);
    cyl(0.0135, 0.0135, 0.075, MET, 0, BY, -(L - 0.037)); for (let i = 0; i < 3; i++) box(0.0285, 0.005, 0.009, 0x070707, 0, BY + 0.004, -(L - 0.02 - i * 0.018));
    const bb = box(0.022, 0.014, 0.024, MD, 0, -0.018, -0.135), ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0075, 0.0026, 6, 20), MD), vmMat(MD)); ring.position.set(0, -0.007, -0.135); g.add(ring);
    g.userData.buis = grp(0, -0.018, -0.135, [bb, ring]);
    g.userData.muzzle = new V3(0, BY, -L - 0.005); g.userData.sight = { y: -0.007, rail: new V3(0, -0.021, -0.27) }; tritDots(g, [[0, -0.0075, -0.782]]);
  } else if (look === 'scar') {
    // SCAR-H: песочная верхняя коробка с длинной планкой, приклад-«сапожок», прямой магазин на 20
    const TN = 0x8f7d5a, TD = 0x786848, MD = 0x1d1f20, PO = 0x26272a, BY = -0.07;
    ext([[-0.09, -0.036], [-0.64, -0.036], [-0.648, -0.046], [-0.648, -0.092], [-0.44, -0.096], [-0.36, -0.1], [-0.09, -0.1]], 0.052, TN);
    box(0.022, 0.01, 0.55, MD, 0, -0.033, -0.365); for (let i = 0; i < 19; i++) box(0.0232, 0.004, 0.008, 0x121212, 0, -0.029, -0.105 - i * 0.028);
    for (let i = 0; i < 4; i++) box(0.0535, 0.01, 0.034, TD, 0, -0.056, -0.45 - i * 0.05);
    box(0.06, 0.018, 0.16, MD, 0, -0.078, -0.55); box(0.02, 0.012, 0.18, MD, 0, -0.101, -0.55);
    ext([[-0.1, -0.1], [-0.375, -0.1], [-0.375, -0.135], [-0.27, -0.135], [-0.25, -0.115], [-0.17, -0.115], [-0.1, -0.106]], 0.046, PO);
    ext([[-0.16, -0.11], [-0.122, -0.11], [-0.092, -0.21], [-0.103, -0.218], [-0.135, -0.214]], 0.033, PO);
    box(0.012, 0.005, 0.085, PO, 0, -0.142, -0.205); box(0.006, 0.022, 0.01, MD, 0, -0.123, -0.19).rotation.x = 0.25;
    box(0.0025, 0.022, 0.085, 0x080808, 0.0268, -0.066, -0.3);
    ext([[-0.09, -0.04], [0.075, -0.044], [0.115, -0.05], [0.13, -0.066], [0.134, -0.2], [0.11, -0.202], [0.075, -0.15], [-0.03, -0.106], [-0.09, -0.1]], 0.044, TN);   // приклад
    box(0.03, 0.02, 0.14, TD, 0, -0.036, 0.03); box(0.046, 0.145, 0.013, 0x141414, 0, -0.132, 0.137);
    const ch = box(0.034, 0.012, 0.016, MD, -0.036, -0.058, -0.4); g.userData.bolt = grp(-0.036, -0.058, -0.4, [ch]);
    const mg = ext([[-0.268, -0.125], [-0.362, -0.125], [-0.37, -0.232], [-0.278, -0.24]], 0.03, 0x34352f), rb = box(0.032, 0.09, 0.006, 0x26272a, 0, -0.18, -0.318); g.userData.mag = grp(0, -0.125, -0.315, [mg, rb]);
    cyl(0.0105, 0.0105, 0.29, MD, 0, BY, -0.79); box(0.026, 0.036, 0.034, MD, 0, -0.058, -0.68);
    box(0.02, 0.014, 0.024, MD, 0, -0.03, -0.625); box(0.004, 0.028, 0.01, MD, -0.01, -0.014, -0.625); box(0.004, 0.028, 0.01, MD, 0.01, -0.014, -0.625); box(0.003, 0.018, 0.004, 0x0b0b0b, 0, -0.014, -0.625);
    cyl(0.0135, 0.0135, 0.065, MD, 0, BY, -0.95); for (let i = 0; i < 3; i++) box(0.0285, 0.005, 0.01, 0x070707, 0, BY + 0.003, -0.93 - i * 0.017);
    const bb = box(0.022, 0.014, 0.026, MD, 0, -0.021, -0.115), ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0075, 0.0026, 6, 20), MD), vmMat(MD)); ring.position.set(0, -0.006, -0.115); g.add(ring);
    g.userData.buis = grp(0, -0.02, -0.115, [bb, ring]);
    g.userData.muzzle = new V3(0, BY, -0.985); g.userData.sight = { y: -0.006, rail: new V3(0, -0.028, -0.26) }; tritDots(g, [[0, -0.0065, -0.627]]);
  } else if (look === 'g3') {
    // G3A3: длинная штампованная коробка, барабанный прицел, трубка взведения над стволом, прямой магазин
    const MET = 0x2a2c2d, MD = 0x1d1f20, PO = 0x2f312f, BY = -0.064, L = 1.02;
    ext([[-0.1, -0.034], [-0.44, -0.034], [-0.44, -0.088], [-0.1, -0.088]], 0.046, MET); half(0.0225, 0.34, MET, 0, -0.036, -0.27);
    for (const y of [-0.05, -0.072]) box(0.0485, 0.004, 0.3, MD, 0, y, -0.27);
    ext([[-0.12, -0.088], [-0.37, -0.088], [-0.37, -0.118], [-0.26, -0.118], [-0.17, -0.112], [-0.12, -0.1]], 0.042, PO);
    ext([[-0.16, -0.105], [-0.122, -0.105], [-0.09, -0.21], [-0.102, -0.218], [-0.136, -0.214]], 0.034, PO);
    box(0.012, 0.005, 0.085, PO, 0, -0.14, -0.2); box(0.006, 0.022, 0.01, MD, 0, -0.12, -0.19).rotation.x = 0.25;
    box(0.0025, 0.022, 0.08, 0x080808, 0.0238, -0.06, -0.3);
    ext([[-0.1, -0.036], [0.02, -0.042], [0.13, -0.056], [0.138, -0.066], [0.142, -0.196], [0.12, -0.196], [0.0, -0.122], [-0.1, -0.092]], 0.044, PO); box(0.044, 0.142, 0.013, 0x141414, 0, -0.128, 0.146);   // приклад
    ext([[-0.44, -0.052], [-0.74, -0.054], [-0.746, -0.066], [-0.735, -0.096], [-0.46, -0.1], [-0.44, -0.09]], 0.05, PO);   // цевьё
    for (let i = 0; i < 7; i++) box(0.0515, 0.006, 0.02, 0x191a19, 0, -0.088, -0.49 - i * 0.034);
    cyl(0.0125, 0.0125, 0.36, MET, 0, -0.036, -0.62); cyl(0.0135, 0.0135, 0.01, MD, 0, -0.036, -0.802);   // трубка взведения
    const ch = box(0.045, 0.01, 0.012, MD, -0.026, -0.036, -0.7); g.userData.bolt = grp(-0.026, -0.036, -0.7, [ch]);
    cyl(0.0095, 0.0095, L - 0.72, MD, 0, BY, -(0.7 + L - 0.05) / 2); cyl(0.0118, 0.0118, 0.07, MD, 0, BY, -L + 0.03); for (const a of [0, 1]) box(0.024, 0.004, 0.03, 0x070707, 0, BY + (a ? 0.004 : -0.004), -L + 0.025);
    box(0.02, 0.04, 0.022, MET, 0, -0.048, -0.8);
    const hd = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0145, 0.0026, 6, 22), MET), vmMat(MET)); hd.position.set(0, -0.012, -0.8); g.add(hd); box(0.003, 0.016, 0.004, 0x0b0b0b, 0, -0.02, -0.8);   // кольцо намушника
    const mg = ext([[-0.272, -0.11], [-0.352, -0.11], [-0.36, -0.226], [-0.28, -0.232]], 0.028, 0x2f3133), rb = box(0.0298, 0.09, 0.02, 0x26272a, 0, -0.168, -0.316); g.userData.mag = grp(0, -0.11, -0.312, [mg, rb]);
    const dr = cyl(0.013, 0.013, 0.024, MD, 0, -0.02, -0.14, 16); dr.rotation.set(0, 0, Math.PI / 2); const bb = box(0.022, 0.012, 0.03, MD, 0, -0.026, -0.14), ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0062, 0.0024, 6, 18), MD), vmMat(MD)); ring.position.set(0, -0.011, -0.14); g.add(ring); dr.scale.setScalar(0.5); dr.position.y = -0.024;
    g.userData.buis = grp(0, -0.02, -0.14, [dr, bb, ring]);
    g.userData.muzzle = new V3(0, BY, -L - 0.008); g.userData.sight = { y: -0.011, rail: new V3(0, -0.014, -0.26) }; tritDots(g, [[0, -0.0115, -0.802]]);
  } else if (look === 'aug') {
    // AUG A3: булл-пап — магазин за рукоятью, зелёный полимерный корпус, планка сверху, складная передняя рукоять
    const GR = 0x4d5a3a, GD = 0x3f4a30, MD = 0x1d1f20, MET = 0x2a2c2d, BY = -0.066, L = 0.72;
    ext([[0.3, -0.05], [0.1, -0.042], [-0.27, -0.05], [-0.33, -0.056], [-0.33, -0.088], [-0.25, -0.1], [0.17, -0.112], [0.286, -0.196], [0.31, -0.196], [0.316, -0.07]], 0.052, GR);
    ext([[-0.172, -0.095], [-0.13, -0.095], [-0.092, -0.208], [-0.104, -0.218], [-0.142, -0.214]], 0.035, GR);
    ext([[-0.142, -0.202], [-0.104, -0.202], [-0.118, -0.216], [-0.26, -0.196], [-0.31, -0.094], [-0.295, -0.09], [-0.245, -0.182]], 0.024, GR);   // скоба на всю кисть
    box(0.006, 0.03, 0.01, MD, 0, -0.114, -0.195).rotation.x = 0.2;
    box(0.054, 0.15, 0.014, 0x141414, 0, -0.124, 0.318); for (let i = 0; i < 3; i++) box(0.0535, 0.006, 0.09, GD, 0, -0.066 - i * 0.014, 0.23);
    box(0.0025, 0.026, 0.08, 0x080808, 0.0268, -0.066, 0.08);
    box(0.034, 0.018, 0.34, MET, 0, -0.04, -0.2); box(0.022, 0.01, 0.4, MD, 0, -0.03, -0.17); for (let i = 0; i < 14; i++) box(0.0232, 0.004, 0.008, 0x121212, 0, -0.026, 0.01 - i * 0.028);
    cyl(0.016, 0.016, 0.13, MET, 0, BY, -0.39); box(0.026, 0.034, 0.05, MET, 0, -0.056, -0.42);
    ext([[-0.385, -0.085], [-0.42, -0.085], [-0.426, -0.19], [-0.412, -0.2], [-0.388, -0.196]], 0.026, GR);   // передняя рукоять
    cyl(0.009, 0.009, L - 0.44, MD, 0, BY, -(0.43 + L - 0.04) / 2); cyl(0.0125, 0.0125, 0.06, MD, 0, BY, -L + 0.03); for (const a of [0, 1]) box(0.0255, 0.004, 0.034, 0x070707, 0, BY + (a ? 0.004 : -0.004), -L + 0.024);
    const mg = ext([[0.035, -0.1], [0.115, -0.1], [0.11, -0.16], [0.09, -0.232], [0.02, -0.215], [0.034, -0.155]], 0.028, 0x5a5a48), mb = box(0.0295, 0.012, 0.074, 0x34352f, 0, -0.226, 0.056); mb.rotation.x = -0.24; g.userData.mag = grp(0, -0.1, 0.07, [mg, mb]);
    const ch = box(0.034, 0.012, 0.016, MD, -0.034, -0.05, -0.3); g.userData.bolt = grp(-0.034, -0.05, -0.3, [ch]);
    const q = [box(0.022, 0.014, 0.024, MD, 0, -0.02, -0.12), box(0.02, 0.014, 0.022, MD, 0, -0.022, -0.355), box(0.004, 0.026, 0.01, MD, -0.01, -0.008, -0.355), box(0.004, 0.026, 0.01, MD, 0.01, -0.008, -0.355), box(0.003, 0.016, 0.004, 0x0b0b0b, 0, -0.009, -0.355)];
    const ring = new THREE.Mesh(vmTag(new THREE.TorusGeometry(0.0075, 0.0026, 6, 20), MD), vmMat(MD)); ring.position.set(0, -0.004, -0.12); g.add(ring); q.push(ring); g.userData.buis = grp(0, -0.02, -0.18, q);
    g.userData.muzzle = new V3(0, BY, -L - 0.008); g.userData.sight = { y: -0.0035, rail: new V3(0, -0.025, -0.14) };
  } else if (look === 'bot_rifle' || look === 'bot_mg' || look === 'bot_rk') {
    const AR = 0x5f656c, DK = 0x2c3036, JT = 0x1b1e22, mg = look === 'bot_mg', rk = look === 'bot_rk';
    box(0.13, 0.13, 0.42, AR, 0.05, -0.12, 0.08);                         // предплечье
    box(0.1, 0.06, 0.3, 0x8a9096, 0.05, -0.04, 0.05);
    box(0.12, 0.12, 0.12, JT, 0.05, -0.12, -0.16);                        // кисть
    if (rk) {
      box(0.2, 0.18, 0.6, DK, 0.02, -0.06, -0.35);
      for (let i = 0; i < 4; i++) cyl(0.035, 0.035, 0.05, 0x111, -0.03 + (i % 2) * 0.09, -0.02 - Math.floor(i / 2) * 0.08, -0.66);
      g.userData.muzzle = new V3(0.02, -0.06, -0.7);
    } else {
      box(mg ? 0.13 : 0.1, mg ? 0.17 : 0.13, mg ? 0.75 : 0.62, DK, 0.03, -0.08, -0.38);
      box(0.05, 0.05, 0.16, JT, 0.03, 0.0, -0.3);
      cyl(mg ? 0.035 : 0.022, mg ? 0.035 : 0.022, 0.4, JT, 0.03, -0.06, -0.85);
      box(0.06, 0.06, 0.07, JT, 0.03, -0.06, -1.06);
      if (mg) box(0.16, 0.2, 0.2, AR, 0.1, -0.2, -0.32); else box(0.05, 0.18, 0.09, AR, 0.03, -0.2, -0.3);
      g.userData.muzzle = new V3(0.03, -0.06, -1.1);
    }
  } else if (look === 'm82') {
    const t = cyl(0.045, 0.045, 1.2, 0x2f3a2a, 0.12, -0.25, -0.55); t.rotation.x = Math.PI / 2 - 0.85;
    box(0.4, 0.04, 0.4, 0x252a24, 0.12, -0.7, -0.2);
    g.userData.muzzle = new V3(0.12, 0.15, -0.95);
  } else if (look === 'kord') {
    box(0.11, 0.14, 0.62, BLK, 0, -0.14, -0.42);
    box(0.09, 0.025, 0.55, 0x222322, 0, -0.06, -0.45);
    cyl(0.028, 0.03, 1.05, 0x141414, 0, -0.08, -1.2);
    box(0.07, 0.07, 0.12, 0x141414, 0, -0.08, -1.75);
    box(0.2, 0.22, 0.24, 0x3d4a2c, 0.17, -0.18, -0.4);
    box(0.36, 0.04, 0.04, 0x1a1a1a, 0, -0.12, 0.02);
    box(0.03, 0.12, 0.03, 0x1a1a1a, -0.16, -0.18, 0.04); box(0.03, 0.12, 0.03, 0x1a1a1a, 0.16, -0.18, 0.04);
    box(0.03, 0.02, 0.03, BLK, 0, -0.018, -0.12);
    box(0.0075, 0.012, 0.006, BLK, -0.006, -0.004, -0.12); box(0.0075, 0.012, 0.006, BLK, 0.006, -0.004, -0.12);
    box(0.003, 0.03, 0.004, 0x111111, 0, -0.016, -1.6); box(0.005, 0.034, 0.01, BLK, -0.013, -0.018, -1.6); box(0.005, 0.034, 0.01, BLK, 0.013, -0.018, -1.6);
    g.userData.muzzle = new V3(0, -0.08, -1.82);
  } else if (look === 'pya') {
    // ПЯ «Грач»: затвор-кожух, рамка, рукоять с магазином на 17, целик и мушка
    const SL = 0x24262a, FR = 0x1c1d1f, Y = -0.05;
    box(0.03, 0.034, 0.2, SL, 0, Y, -0.145);                                                       // кожух-затвор
    for (let i = 0; i < 6; i++) box(0.031, 0.024, 0.003, 0x121314, 0, Y - 0.002, -0.07 + i * 0.008); // насечки
    box(0.008, 0.014, 0.05, 0x050505, 0.012, Y + 0.004, -0.16);                                   // окно выброса
    box(0.026, 0.024, 0.15, FR, 0, Y - 0.028, -0.165);                                            // рамка
    box(0.008, 0.008, 0.006, FR, 0, Y + 0.021, -0.24); box(0.006, 0.008, 0.006, FR, -0.008, Y + 0.021, -0.055); box(0.006, 0.008, 0.006, FR, 0.008, Y + 0.021, -0.055);   // мушка, целик
    box(0.012, 0.006, 0.05, FR, 0, Y - 0.06, -0.15); box(0.006, 0.022, 0.008, FR, 0, Y - 0.05, -0.172).rotation.x = 0.2;   // скоба, крючок
    const gr = ext([[-0.11, Y - 0.04], [-0.05, Y - 0.04], [-0.03, Y - 0.16], [-0.085, Y - 0.165]], 0.03, 0x1a1a1a);
    const mg = box(0.024, 0.012, 0.05, 0x2a2b2d, 0, Y - 0.17, -0.06);
    g.userData.mag = grp(0, Y - 0.1, -0.07, [mg]); g.userData.slide = gr;
    cyl(0.0048, 0.0048, 0.003, 0x030303, 0, Y, -0.246);
    g.userData.muzzle = new V3(0, Y, -0.25);
    g.userData.sight = { y: Y + 0.025, rail: new V3(0, Y + 0.02, -0.12), side: true };
  } else if (look === 'ptrk') {
    // ПТРК: транспортно-пусковой контейнер на блоке наведения, визир, складные сошки
    const OL = 0x4d5a3a, Y = -0.03;
    cyl(0.027, 0.027, 0.9, OL, 0, Y + 0.02, -0.25); for (const z of [-0.65, 0.15]) cyl(0.031, 0.031, 0.025, 0x3a4430, 0, Y + 0.02, z);
    box(0.07, 0.07, 0.15, 0x3b4232, 0, Y - 0.05, -0.05);                     // блок управления
    box(0.035, 0.045, 0.12, 0x23262a, -0.05, Y - 0.02, -0.02); cyl(0.016, 0.016, 0.03, 0x111111, -0.05, Y - 0.02, 0.05);   // визир
    ext([[-0.03, Y - 0.13], [0.0, Y - 0.13], [0.02, Y - 0.22], [-0.012, Y - 0.225]], 0.03, 0x24221f);
    for (const sx of [-1, 1]) { const l = box(0.012, 0.012, 0.3, 0x2a2c2d, sx * 0.05, Y - 0.17, -0.3); l.rotation.x = 0.9; l.rotation.z = sx * 0.2; }
    g.userData.muzzle = new V3(0, Y + 0.02, -0.75); g.userData.sight = { y: Y - 0.04, rail: new V3(-0.075, Y, -0.02), side: true };
  } else if (look === 'ags') {
    // АГС-17 со станка, вид из-за спины наводчика: две рукоятки у рук, короб уходит вперёд и вниз, барабан справа, прицел слева
    const DK = 0x2c2f2c, OL = 0x47513a, Y = -0.17;
    box(0.085, 0.075, 0.36, DK, 0, Y, -0.3);
    box(0.06, 0.02, 0.3, 0x232523, 0, Y + 0.047, -0.3);
    cyl(0.017, 0.017, 0.34, 0x1d1e1f, 0, Y + 0.005, -0.64); for (let i = 0; i < 5; i++) cyl(0.024, 0.024, 0.012, 0x1d1e1f, 0, Y + 0.005, -0.5 - i * 0.035);
    const dr = cyl(0.07, 0.07, 0.05, OL, 0.075, Y - 0.02, -0.28); dr.rotation.z = Math.PI / 2;
    g.userData.mag = grp(0, 0, 0, [dr]);
    box(0.13, 0.014, 0.014, DK, 0, Y + 0.0, -0.1);
    for (const sx of [-1, 1]) { box(0.012, 0.05, 0.012, DK, sx * 0.06, Y + 0.02, -0.1); cyl(0.013, 0.013, 0.05, 0x1a1a1a, sx * 0.06, Y + 0.05, -0.1).rotation.x = Math.PI / 2; }
    box(0.03, 0.045, 0.08, 0x23262a, -0.06, Y + 0.07, -0.2); cyl(0.012, 0.012, 0.02, 0x111111, -0.06, Y + 0.075, -0.155);
    g.userData.muzzle = new V3(0, Y + 0.005, -0.82); g.userData.sight = { y: Y + 0.075, rail: new V3(-0.06, Y + 0.07, -0.2), side: true };
  } else if (look === 'rpg') {
    // РПГ-7В: труба с деревянной теплозащитой, раструб, две рукояти, ПГО-7, выстрел ПГ-7 в стволе
    const OL = 0x4b5636, Y = -0.07;
    cyl(0.0205, 0.0205, 0.95, 0x2a2c2d, 0, Y, -0.2);
    cyl(0.03, 0.03, 0.24, 0x6b4a30, 0, Y, -0.12); for (const z of [-0.24, 0.0]) cyl(0.032, 0.032, 0.012, 0x2a2c2d, 0, Y, z);
    cyl(0.026, 0.05, 0.16, 0x2a2c2d, 0, Y, 0.34); cyl(0.024, 0.024, 0.04, 0x2a2c2d, 0, Y, 0.25);
    ext([[-0.06, Y - 0.02], [-0.025, Y - 0.02], [0.005, Y - 0.12], [-0.032, Y - 0.125]], 0.03, 0x24221f);
    ext([[-0.33, Y - 0.02], [-0.3, Y - 0.02], [-0.285, Y - 0.1], [-0.318, Y - 0.105]], 0.03, 0x24221f);
    box(0.014, 0.03, 0.05, 0x2a2c2d, 0, Y - 0.032, -0.05);
    box(0.03, 0.05, 0.13, 0x1c1e1f, -0.05, Y + 0.035, -0.1); cyl(0.016, 0.016, 0.05, 0x111111, -0.05, Y + 0.042, -0.02); cyl(0.017, 0.017, 0.04, 0x111111, -0.05, Y + 0.042, -0.18);
    box(0.02, 0.012, 0.03, 0x2a2c2d, -0.03, Y + 0.012, -0.1);
    const st = cyl(0.018, 0.024, 0.2, 0x55633b, 0, Y, -0.66), mo = cyl(0.045, 0.034, 0.08, 0x55633b, 0, Y, -0.8), bo = cyl(0.045, 0.045, 0.12, 0x55633b, 0, Y, -0.9);
    const cone = new THREE.Mesh(vmTag(new THREE.ConeGeometry(0.045, 0.16, 16), 0x55633b), vmMat(0x55633b)); cone.rotation.x = -Math.PI / 2; cone.position.set(0, Y, -1.04); g.add(cone);
    const fz = cyl(0.008, 0.008, 0.04, 0x8a7a50, 0, Y, -1.13), band = cyl(0.046, 0.046, 0.012, 0x222222, 0, Y, -0.86);
    g.userData.mag = grp(0, Y, -0.6, [st, mo, bo, cone, fz, band]);
    g.userData.muzzle = new V3(0, Y, -0.7);
  }
  return mergeVM(g);
}
/* ---------------- руки в перчатках и рукава ---------------- */
const camoTex = canvasTex(64, 64, (c) => {
  c.fillStyle = '#5c6343'; c.fillRect(0, 0, 64, 64);
  const cols = ['#434a30', '#706b49', '#383d29', '#7b7b56', '#4f553a'];
  for (let i = 0; i < 40; i++) {
    c.fillStyle = cols[i % cols.length]; const x = Math.random() * 64, y = Math.random() * 64, a = 3 + Math.random() * 8, b = 2 + Math.random() * 4, r = Math.random() * 3;
    for (const ox of [-64, 0, 64]) for (const oy of [-64, 0, 64]) { c.beginPath(); c.ellipse(x + ox, y + oy, a, b, r, 0, TAU); c.fill(); }   // бесшовно
  }
});
camoTex.wrapS = camoTex.wrapT = THREE.RepeatWrapping; camoTex.repeat.set(2, 2);
const ARM = { glove: new THREE.MeshLambertMaterial({ color: 0x3c3e34 }), sleeve: new THREE.MeshLambertMaterial({ map: camoTex }), cuff: new THREE.MeshLambertMaterial({ color: 0x40462f }) };
function setArmsSide(side) {   // рукава под цвет своей стороны: зелёные — «лес», серые — серо-синий камуфляж
  ARM.sleeve.color.setHex(side === 'r' ? 0xa4abb5 : 0xffffff); ARM.cuff.color.setHex(side === 'r' ? 0x4a4f57 : 0x40462f);
}
// склейка кусков одного материала в одну геометрию: руки — это 2 вызова отрисовки, а не 20
function mergeGeos(list) {
  let n = 0; const gs = list.map((g) => { const q = g.index ? g.toNonIndexed() : g; n += q.attributes.position.count; return q; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of gs) { const c = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += c; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeBoundingSphere(); return geo;
}
const _am = new THREE.Matrix4(), _aq = new THREE.Quaternion(), _ae = new THREE.Euler();
function limbG(a, b, r1, r2, seg) {   // усечённый конус от a к b
  const d = b.clone().sub(a), L = d.length(), g = new THREE.CylinderGeometry(r2, r1, L, seg || 10, 1);
  _aq.setFromUnitVectors(new V3(0, 1, 0), d.clone().normalize()); _am.compose(a.clone().addScaledVector(d, 0.5), _aq, new V3(1, 1, 1)); g.applyMatrix4(_am); return g;
}
function ellG(x, y, z, sx, sy, sz, rx, ry, rz) { const g = new THREE.SphereGeometry(1, 10, 7); _am.compose(new V3(x, y, z), _aq.setFromEuler(_ae.set(rx || 0, ry || 0, rz || 0)), new V3(sx, sy, sz)); g.applyMatrix4(_am); return g; }
// cfg: r — центр пистолетной рукоятки, rt — её наклон, gr — её «радиус»; l — центр цевья, lr — радиус цевья; hs — масштаб кистей
function buildArms(cfg) {
  let glove = [], sleeve = [], cuff = []; const hs = cfg.hs || 1, T = (g, m) => { g.applyMatrix4(m); return g; };
  const g = new THREE.Group(), side = () => { const q = new THREE.Group(); [[glove, ARM.glove], [cuff, ARM.cuff], [sleeve, ARM.sleeve]].forEach(([l, m]) => { const mesh = new THREE.Mesh(mergeGeos(l), m); mesh.renderOrder = 1; q.add(mesh); }); glove = []; sleeve = []; cuff = []; g.add(q); return q; };
  // правая: обхват рукоятки — кисть справа-сзади, четыре пальца вокруг передней стороны, большой палец сверху слева
  { const mR = new THREE.Matrix4().compose(new V3(...cfg.r), _aq.setFromEuler(_ae.set(cfg.rt || 0, 0, 0)), new V3(hs, hs, hs)), R = (cfg.gr || 0.019) / hs + 0.0092;
    glove.push(T(ellG(0.025, 0.0, 0.016, 0.017, 0.046, 0.04, 0, 0.35, -0.12), mR));
    for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(R, i === 3 ? 0.0082 : 0.0094, 5, 9, Math.PI + 0.5); g.rotateX(-Math.PI / 2); g.rotateY(-0.45); g.translate(0, 0.026 - i * 0.0185, 0); glove.push(T(g, mR)); }
    glove.push(T(limbG(new V3(0.016, 0.036, 0.022), new V3(-0.018, 0.05, -0.022), 0.0105, 0.0085, 7), mR));
    glove.push(T(limbG(new V3(0.03, -0.02, 0.04), new V3(0.05, -0.06, 0.1), 0.03, 0.033, 10), mR));
    cuff.push(T(limbG(new V3(0.046, -0.052, 0.088), new V3(0.06, -0.08, 0.13), 0.039, 0.041, 10), mR));
    sleeve.push(T(limbG(new V3(0.056, -0.075, 0.122), new V3(0.15, -0.26, 0.42), 0.042, 0.056, 12), mR)); }
  g.userData.R = side();
  // левая: цевьё лежит в ладони, пальцы обхватывают его справа, большой палец — вдоль левого бока
  { const mL = new THREE.Matrix4().compose(new V3(...cfg.l), _aq.set(0, 0, 0, 1), new V3(hs, hs, hs)), R = (cfg.lr || 0.031) / hs + 0.0088;
    glove.push(T(ellG(-0.006, -R - 0.004, 0.004, 0.036, 0.017, 0.048, 0, 0, 0.35), mL));
    for (let i = 0; i < 4; i++) { const g = new THREE.TorusGeometry(R, i === 3 ? 0.0078 : 0.009, 5, 9, Math.PI * 0.5 + 0.75); g.rotateZ(-Math.PI / 2 - 0.15); g.translate(0, 0, -0.03 + i * 0.019); glove.push(T(g, mL)); }
    glove.push(T(limbG(new V3(-R - 0.004, -0.02, 0.03), new V3(-R - 0.002, 0.008, -0.035), 0.0105, 0.0085, 7), mL));
    glove.push(T(limbG(new V3(-0.03, -R - 0.012, 0.035), new V3(-0.06, -R - 0.05, 0.1), 0.029, 0.032, 10), mL));
    cuff.push(T(limbG(new V3(-0.056, -R - 0.045, 0.09), new V3(-0.075, -R - 0.075, 0.13), 0.038, 0.04, 10), mL));
    sleeve.push(T(limbG(new V3(-0.07, -R - 0.07, 0.12), new V3(-0.4, -R - 0.27, 0.36), 0.041, 0.056, 12), mL)); }
  g.userData.L = side();
  return g;
}
const ARMS_AT = {
  ak:  { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.575], lr: 0.03 },
  rpk: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.575], lr: 0.03 },
  akgp: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.112, -0.52], lr: 0.026 },
  saiga: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.56], lr: 0.03 },
  pya: { r: [0, -0.112, -0.05], rt: -0.2, gr: 0.017, l: [-0.012, -0.125, -0.075], lr: 0.02 },
  pkm: { r: [0, -0.16, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.07, -0.47], lr: 0.034 },
  m4:  { r: [0, -0.155, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.064, -0.52], lr: 0.03 },
  akm: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.575], lr: 0.03 },
  ak12: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.066, -0.575], lr: 0.032 },
  val: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.55], lr: 0.03 },
  m16: { r: [0, -0.155, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.064, -0.56], lr: 0.03 },
  hk416: { r: [0, -0.155, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.066, -0.53], lr: 0.032 },
  scar: { r: [0, -0.158, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.072, -0.53], lr: 0.034 },
  g3: { r: [0, -0.158, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.07, -0.58], lr: 0.032 },
  aug: { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.145, -0.405], lr: 0.022 },
  rpg: { r: [0, -0.142, -0.028], rt: -0.28, gr: 0.018, l: [0, -0.07, -0.42], lr: 0.025 },
  ptrk: { r: [0, -0.16, -0.05], rt: -0.28, gr: 0.018, l: [0, -0.16, -0.36], lr: 0.025 },
  ags: { r: [0.06, -0.12, -0.1], rt: -0.1, gr: 0.015, l: [-0.06, -0.12, -0.1], lr: 0.015 },
  svd:   { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.62], lr: 0.03 },
  vss:   { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.072, -0.55], lr: 0.03 },
  sv98:  { r: [0, -0.158, -0.14], rt: -0.3, gr: 0.02, l: [0, -0.075, -0.52], lr: 0.032 },
  m24:   { r: [0, -0.158, -0.14], rt: -0.3, gr: 0.02, l: [0, -0.075, -0.52], lr: 0.032 },
  awm:   { r: [0, -0.158, -0.14], rt: -0.3, gr: 0.02, l: [0, -0.075, -0.52], lr: 0.032 },
  t5000: { r: [0, -0.155, -0.127], rt: -0.27, gr: 0.019, l: [0, -0.052, -0.5], lr: 0.036 },
  m107:  { r: [0, -0.17, -0.137], rt: -0.27, gr: 0.02, l: [0, -0.07, -0.47], lr: 0.04 },
  ksvk:  { r: [0, -0.157, -0.134], rt: -0.27, gr: 0.02, l: [0, -0.085, -0.4], lr: 0.04 },
};
const HIP_A = new V3(0.0, -0.03, -0.24), HIP_P = new V3(0.07, -0.035, -0.27), HIP_S = new V3(0.13, -0.112, -0.13), HIP_I = new V3(0.125, -0.09, -0.08), HIP_R = new V3(0.17, -0.03, 0.05), ADS = new V3(0, 0, -0.1);
const VMROT = { y: 0.035, z: -0.07, x: 0.02 };   // оружие у бедра почти параллельно линии взгляда
// оптика на оружии: 3D-модели коллиматора, голографа, ACOG, оптики 2–6×, ПСО; axis — высота оптической оси над основанием
const LENS = new THREE.MeshBasicMaterial({ color: 0x9fb0a0, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
const OPEN_MAT = {};
function buildOptic(id, side) {
  const g = new THREE.Group(); const { box, cyl } = vmKit(g); const BK = 0x2b2c2a, DK = 0x1d1f20;
  const tube = (r, l, c, y, z) => { if (!OPEN_MAT[c]) { OPEN_MAT[c] = vmMat(c).clone(); OPEN_MAT[c].side = THREE.DoubleSide; }
    const m = new THREE.Mesh(vmTag(new THREE.CylinderGeometry(r, r, l, 20, 1, true), c), OPEN_MAT[c]); m.rotation.x = Math.PI / 2; m.position.set(0, y, z); g.add(m); return m; };
  const ring = (r, t, c, y, z) => { const m = new THREE.Mesh(vmTag(new THREE.TorusGeometry(r, t, 6, 22), c), vmMat(c)); m.position.set(0, y, z); g.add(m); return m; };
  const lens = (r, y, z) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 20), LENS); m.position.set(0, y, z); g.add(m); return m; };
  let axis = 0.034;
  const psoL = id === 'pso' || id === 'posp';
  if (side && !psoL) {   // боковой кронштейн «ласточкин хвост» для АК: плита слева + мост над крышкой
    box(0.006, 0.05, 0.09, DK, -0.03, -0.012, 0.01); box(0.058, 0.012, 0.07, DK, 0, 0.006, 0); box(0.012, 0.03, 0.02, DK, -0.03, -0.03, 0.04);
  }
  const b0 = side && !psoL ? 0.012 : 0;
  if (id === 'reddot') {
    axis = 0.036;
    box(0.03, 0.014, 0.05, DK, 0, b0 + 0.007, 0); box(0.022, 0.012, 0.03, BK, 0, b0 + 0.018, 0);
    tube(0.021, 0.085, BK, b0 + axis, 0); ring(0.021, 0.0035, BK, b0 + axis, 0.042); ring(0.022, 0.004, BK, b0 + axis, -0.042);
    box(0.012, 0.012, 0.02, BK, 0, b0 + axis + 0.026, -0.005); box(0.012, 0.012, 0.02, BK, 0.026, b0 + axis, -0.005);
    lens(0.02, b0 + axis, -0.04);
  } else if (id === 'holosight') {
    axis = 0.034;
    box(0.036, 0.02, 0.1, BK, 0, b0 + 0.01, 0.005); box(0.03, 0.012, 0.03, DK, 0, b0 + 0.026, 0.04);
    box(0.054, 0.005, 0.064, BK, 0, b0 + 0.063, -0.016); box(0.005, 0.044, 0.064, BK, -0.0255, b0 + 0.042, -0.016); box(0.005, 0.044, 0.064, BK, 0.0255, b0 + 0.042, -0.016);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.04), LENS); gl.position.set(0, b0 + 0.041, -0.03); g.add(gl);
  } else if (id === 'acog') {
    axis = 0.04;
    box(0.028, 0.02, 0.09, DK, 0, b0 + 0.01, 0);
    cyl(0.021, 0.026, 0.15, BK, 0, b0 + axis, -0.005, 18); cyl(0.022, 0.022, 0.02, DK, 0, b0 + axis, 0.075, 18);
    box(0.008, 0.008, 0.11, 0x3d5a2c, 0, b0 + axis + 0.026, -0.01); box(0.014, 0.012, 0.018, BK, 0.025, b0 + axis, 0);
  } else if (id === 'lpvo') {
    axis = 0.04;
    box(0.026, 0.026, 0.02, DK, 0, b0 + 0.013, 0.05); box(0.026, 0.026, 0.02, DK, 0, b0 + 0.013, -0.06);
    cyl(0.0135, 0.0135, 0.15, BK, 0, b0 + axis, -0.005); cyl(0.02, 0.016, 0.07, BK, 0, b0 + axis, 0.1); cyl(0.023, 0.016, 0.06, BK, 0, b0 + axis, -0.105);
    cyl(0.011, 0.011, 0.02, DK, 0, b0 + axis + 0.02, -0.005).rotation.x = 0; box(0.022, 0.012, 0.012, DK, 0.018, b0 + axis, -0.005);
  } else if (psoL) {   // ПСО-1 / ПОСП: на АК и СВД — на боковом кронштейне, смещён влево от оси ствола
    axis = side ? 0.055 : 0.05; const ox = side ? -0.036 : 0, k = id === 'posp' ? 1.15 : 1;
    if (side) { box(0.012, 0.062, 0.12, DK, -0.033, -0.03, 0); box(0.024, 0.045, 0.1, DK, ox, 0.022, 0); box(0.008, 0.02, 0.02, 0x3a3b38, -0.042, -0.035, 0.04); }
    else box(0.03, 0.03, 0.12, DK, 0, 0.016, 0);
    cyl(0.015 * k, 0.015 * k, 0.21, BK, ox, b0 + axis, -0.01); cyl(0.016 * k, 0.021 * k, 0.045, BK, ox, b0 + axis, -0.135); cyl(0.019, 0.019, 0.05, 0x151515, ox, b0 + axis, 0.12);
    cyl(0.021, 0.019, 0.03, 0x101010, ox, b0 + axis, 0.16);
    cyl(0.012, 0.012, 0.024, DK, ox, b0 + axis + 0.02, -0.02).rotation.x = 0; const t2 = cyl(0.012, 0.012, 0.024, DK, ox - 0.02, b0 + axis, -0.02); t2.rotation.set(0, 0, Math.PI / 2);
    box(0.006, 0.016, 0.03, 0x3a3b38, ox + 0.016, b0 + axis + 0.004, 0.05);   // лампочка подсветки
    lens(0.019 * k, b0 + axis, -0.158).position.x = ox;
  } else if (id === 'thermo') {
    axis = 0.05;
    box(0.03, 0.028, 0.1, DK, 0, 0.014, 0); box(0.052, 0.062, 0.19, BK, 0, axis, 0); cyl(0.03, 0.03, 0.05, BK, 0, axis, -0.12, 18); cyl(0.02, 0.022, 0.05, 0x101010, 0, axis, 0.12);
    box(0.012, 0.012, 0.02, DK, 0.03, axis + 0.01, 0.02); box(0.012, 0.012, 0.02, DK, 0.03, axis + 0.01, -0.02); lens(0.027, axis, -0.146);
  } else {   // винтовочная оптика (Mil-Dot, MOA, «Ёлка»): кольца, труба 30 мм, объектив, окуляр, барабаны
    axis = 0.046; const ro = id === 'tree' ? 0.029 : 0.025, ln = id === 'tree' ? 0.25 : 0.22;
    [0.07, -0.07].forEach((z) => { box(0.026, 0.03, 0.022, DK, 0, 0.015, z); cyl(0.0175, 0.0175, 0.022, DK, 0, axis, z, 16); });
    cyl(0.0152, 0.0152, ln, BK, 0, axis, -0.01, 16); cyl(0.016, ro, 0.085, BK, 0, axis, -0.01 - ln / 2 - 0.04, 20); cyl(0.0205, 0.017, 0.075, BK, 0, axis, -0.01 + ln / 2 + 0.035, 18);
    const te = cyl(0.013, 0.013, 0.026, DK, 0, axis + 0.024, -0.01, 14); te.rotation.x = 0; const tw = cyl(0.013, 0.013, 0.026, DK, 0.024, axis, -0.01, 14); tw.rotation.set(0, 0, Math.PI / 2);
    if (id === 'tree') { const tp = cyl(0.011, 0.011, 0.022, DK, -0.022, axis, -0.01, 12); tp.rotation.set(0, 0, Math.PI / 2); }
    box(0.03, 0.006, 0.05, BK, 0, axis + 0.004, 0.035).visible = false;
    lens(ro * 0.9, axis, -0.01 - ln / 2 - 0.083);
  }
  g.userData.axis = b0 + axis; return mergeVM(g);
}
function supSync(mdl, rf) {
  const U = mdl.userData, on = supOn(rf), gun = U.gun || mdl, mz = gun.userData.muzzle || U.muzzle; if (!mz) return;
  if (on && !U.supM) {
    const [l, r] = SILN[rf.id], g = new THREE.Group(), { cyl, box } = vmKit(g), C = 0x26282a, D = 0x17181a;
    cyl(r, r, l, C, 0, 0, -l / 2 + 0.035, 18); cyl(r * 1.05, r * 1.05, 0.014, D, 0, 0, 0.026, 18); cyl(r * 0.86, r * 0.86, 0.008, D, 0, 0, -l + 0.032, 18); cyl(0.0065, 0.0065, 0.003, 0x030303, 0, 0, -l + 0.027, 12);
    for (let i = 0; i < 3; i++) cyl(r * 1.015, r * 1.015, 0.004, D, 0, 0, -l * 0.55 - i * 0.018, 18);
    mergeVM(g); g.position.copy(mz); gun.add(g); U.supM = g;
  }
  if (U.supM) U.supM.visible = on;
}
// включить нужную оптику на модели и пересчитать линию прицеливания
function opticSync() {
  const mdl = rifleHolder.children[0]; if (!mdl) return; const U = mdl.userData, rf = curRifle(), sc = curScope();
  if (!U.sight) { U.sightY = null; supSync(mdl, rf); updateOpticBtn(); return; }
  if (!U.gun) U.gun = mdl;
  if (!U.optics) U.optics = {};
  const want = U.sight.rail && !(sc.iron && !sc.dot) && OPTIC_OK.indexOf(sc.id) >= 0 ? sc.id : null;
  if (want && !U.optics[want]) { const q = buildOptic(want, U.sight.side); q.position.copy(U.sight.rail); U.gun.add(q); U.optics[want] = q; }
  for (const k in U.optics) U.optics[k].visible = k === want;
  if (U.gun.userData.buis) U.gun.userData.buis.visible = !want;
  if (U.gun.userData.irons) U.gun.userData.irons.visible = !want;
  supSync(mdl, rf);
  U.sightY = want ? U.sight.rail.y + U.optics[want].userData.axis : U.sight.y;
  U.dotZ = want && SCOPES[want].dot ? 0.05 : 0; U.want = want;
  updateOpticBtn();
}
// смена прицела прямо в бою: мушка → коллиматор → голограф → ACOG → 2–6× → ПСО → мушка
const OPT_CAN = AR_IDS.concat(['rpk']), OPTIC_OK = AUTO_SC.concat(['mildot', 'moa', 'tree', 'posp', 'thermo']);
const OPT_SHORT = { iron: 'МУШКА', reddot: 'КОЛЛИМ.', holosight: 'ГОЛОГР.', acog: 'ACOG 4×', lpvo: '2–6×', pso: 'ПСО 4×', mildot: 'MIL-DOT', moa: 'MOA', tree: 'ЁЛКА', posp: 'ПОСП 8×', thermo: 'ТЕПЛОВ.' };
const isSn = (rf) => rf.type === 'sniper' && rf.org !== 'BOT';
const optCur = (rf) => (isSn(rf) ? (S.scopes[rf.id] === 'iron_sn' ? 'iron' : scopeOf(rf).id) : AUTO_SC.indexOf(S.scopes[rf.id]) >= 0 ? S.scopes[rf.id] : 'iron');
function updateOpticBtn() {
  const b = $('bOptic'); if (!b) return; const rf = curRifle(), ok = optHas(rf) || !!SILN[rf.id];
  b.hidden = !ok; if (!ok) return;
  $('opticTxt').textContent = optHas(rf) ? OPT_SHORT[optCur(rf)] || 'ОПТИКА' : 'ГЛУШИТ.'; b.classList.toggle('sup', supOn(rf));
}
// колесо прицелов: нажал на кнопку прицела — вокруг неё все прицелы к этому оружию и глушитель; можно вести палец и отпустить на нужном
const SN_SC = ['pso', 'posp', 'mildot', 'moa', 'tree', 'thermo'];
const optHas = (rf) => OPT_CAN.indexOf(rf.id) >= 0 || isSn(rf);
const optList = (rf) => (isSn(rf) ? ['iron'].concat(SN_SC) : OPT_CAN.indexOf(rf.id) >= 0 ? ['iron'].concat(AUTO_SC) : []);
function setOptic(next) {
  const rf = curRifle(), sn = isSn(rf); if (!optHas(rf) || HOOK.dead || optList(rf).indexOf(next) < 0 || next === optCur(rf)) return false;
  return startAction('optic', 1.1, () => {
    if (curRifle() !== rf) return;
    S.scopes[rf.id] = next === 'iron' ? (sn ? 'iron_sn' : null) : next; const st = curTur(); st.zoom = null; st.drum = 1; st.e = 0; st.w = 0; save();
    opticSync(); updateAimUI(); updateWeaponUI(); sfx('click', 0.8); sfx('magIn', 0.25, 0.05);
    if (HOOK.toast) HOOK.toast(next === 'iron' ? 'Оптика снята — открытый прицел (мушка)' : 'Установлен прицел: ' + SCOPES[next].name);
  }, 0.55);
}
function toggleSup() {
  const rf = curRifle(); if (!SILN[rf.id] || HOOK.dead) return false; const on = !supOn(rf);
  return startAction('optic', 1.5, () => {
    if (curRifle() !== rf) return;
    if (!S.sup) S.sup = {}; S.sup[rf.id] = on; save(); opticSync(); updateWeaponUI(); sfx('gear1', 0.6); sfx('click', 0.6, 0.12);
    if (HOOK.toast) HOOK.toast(on ? 'Глушитель накручен: тише, без вспышки, отдача слабее; пуля чуть медленнее' : 'Глушитель снят');
  }, 0.6);
}
// клавиша «,» — следующий прицел по кругу
function cycleOptic() { const l = optList(curRifle()); if (l.length) setOptic(l[(l.indexOf(optCur(curRifle())) + 1) % l.length]); }
const OWH = { pid: null, x: 0, y: 0, hot: null, el: null };
const OPT_ICO = {
  iron: '<path d="M8 24V12M24 24V12M16 24V14M5 24h22"/>', reddot: '<rect x="7" y="7" width="18" height="15" rx="4"/><circle cx="16" cy="14.5" r="1.8" fill="#ff5a3c" stroke="none"/><path d="M10 25h12"/>', holosight: '<rect x="6" y="7" width="20" height="16" rx="2"/><circle cx="16" cy="15" r="4.6" stroke="#ff5a3c"/><circle cx="16" cy="15" r="1" fill="#ff5a3c" stroke="none"/>',
  acog: '<circle cx="16" cy="16" r="10"/><path d="M16 26V15M13 15l3-4 3 4" stroke="#ff7a4c"/>', lpvo: '<circle cx="16" cy="16" r="10"/><path d="M6 16h7M19 16h7M16 19v7"/><circle cx="16" cy="16" r="2.4" stroke="#ff7a4c"/>', pso: '<circle cx="16" cy="16" r="10"/><path d="M12.5 17l3.5-4 3.5 4M12.5 21l3.5-3 3.5 3M7 16h3M22 16h3"/>',
  posp: '<circle cx="16" cy="16" r="10"/><path d="M12.5 15l3.5-4 3.5 4M12.5 19l3.5-3 3.5 3M12.5 23l3.5-3 3.5 3"/>', mildot: '<circle cx="16" cy="16" r="10"/><path d="M6 16h20M16 6v20"/><circle cx="11" cy="16" r="1"/><circle cx="21" cy="16" r="1"/><circle cx="16" cy="21" r="1"/>', moa: '<circle cx="16" cy="16" r="10"/><path d="M6 16h20M16 6v20M12 14.5v3M20 14.5v3M14.5 20h3"/>',
  tree: '<circle cx="16" cy="16" r="10"/><path d="M6 16h20M16 6v20M13 19h6M12 22h8"/>', thermo: '<rect x="6" y="8" width="20" height="16" rx="3"/><path d="M16 11c3 3 3 5 1.5 7a2.6 2.6 0 0 1-4 0C12 16 14.5 14 16 11z" stroke="#ff9a4c"/>', sup: '<rect x="4" y="12" width="18" height="8" rx="2"/><path d="M22 16h6M9 12v8M13 12v8"/>',
};
function optWheelInit() {
  const w = OWH.el = document.createElement('div'); w.id = 'optWheel'; w.hidden = true; document.getElementById('hud').appendChild(w);
  const at = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest ? e.closest('#optWheel .rb') : null; };
  const pick = (b) => { w.hidden = true; const k = b.dataset.k; if (k === 'sup') toggleSup(); else setOptic(k); };
  $('bOptic').addEventListener('pointerdown', (e) => {
    if (document.body.classList.contains('editing')) return;
    e.preventDefault(); e.stopPropagation(); audioInit(); if (!w.hidden) { w.hidden = true; return; }
    if (!optWheelOpen()) return; OWH.pid = e.pointerId; OWH.x = e.clientX; OWH.y = e.clientY; OWH.hot = null;
  });
  document.addEventListener('pointermove', (e) => {
    if (OWH.pid !== e.pointerId || w.hidden) return;
    const h = Math.hypot(e.clientX - OWH.x, e.clientY - OWH.y) > 20 ? at(e.clientX, e.clientY) : null;
    if (h !== OWH.hot) { if (OWH.hot) OWH.hot.classList.remove('hot'); OWH.hot = h; if (h) h.classList.add('hot'); }
  });
  document.addEventListener('pointerup', (e) => { if (OWH.pid !== e.pointerId) return; OWH.pid = null; const h = OWH.hot; OWH.hot = null; if (h && !w.hidden) pick(h); });
  document.addEventListener('pointercancel', (e) => { if (OWH.pid === e.pointerId) OWH.pid = null; });
  w.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); const b = e.target.closest('.rb'); if (b) pick(b); else w.hidden = true; });
  document.addEventListener('pointerdown', (e) => { if (!w.hidden && !e.target.closest('#optWheel,#bOptic')) w.hidden = true; });
}
function optWheelOpen() {
  const w = OWH.el, rf = curRifle(), cur = optCur(rf), list = optList(rf).concat(SILN[rf.id] ? ['sup'] : []); if (!list.length || HOOK.dead) return false;
  const n = list.length, sz = 56, H = innerHeight, W = innerWidth, R = clamp(n * 12.5, 70, Math.min(112, H / 2 - sz / 2 - 8)), half = R + sz / 2 + 8;
  const br = $('bOptic').getBoundingClientRect(), cx = clamp(Math.min(br.left + br.width / 2, W * 0.66), half, W - half), cy = clamp(br.top + br.height / 2, half, H - half);
  w.style.left = (cx - half) + 'px'; w.style.top = (cy - half) + 'px'; w.style.width = w.style.height = 2 * half + 'px';
  w.innerHTML = '<div class="owc"><b>' + rf.name + '</b>' + (optHas(rf) ? SCOPES[cur === 'iron' ? rf.type === 'sniper' ? 'iron_sn' : rf.scope : cur].name : supOn(rf) ? 'с глушителем' : 'без глушителя') + '</div>' + list.map((k, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n, on = k === 'sup' ? supOn(rf) : k === cur;
    return '<button type="button" class="rb sm' + (on ? ' on' : '') + (k === 'sup' ? ' osup' : '') + '" data-k="' + k + '" style="left:' + (half + Math.cos(a) * R) + 'px;top:' + (half + Math.sin(a) * R) + 'px"><svg viewBox="0 0 32 32">' + OPT_ICO[k] + '</svg><span>' + (k === 'sup' ? (on ? 'СНЯТЬ ГЛУШ.' : 'ГЛУШИТЕЛЬ') : OPT_SHORT[k]) + '</span></button>'; }).join('');
  w.hidden = false; return true;
}
// основной автомат игрока: заменяет АК/M4 в наборах ролей и заданий
const arMain = (id) => ((id === 'ak' || id === 'm4') && AR_IDS.indexOf(S.ar) >= 0 ? S.ar : id);
function menuAR() {
  const nm = (id) => RIFLES.find((r) => r.id === id);
  chips($('mAr'), [['', 'Как у роли']].concat(AR_IDS.map((id) => [id, nm(id).name])), AR_IDS.indexOf(S.ar) >= 0 ? S.ar : '', (id) => { S.ar = id || null; save(); renderMenu(); });
  const r = nm(S.ar); $('mArN').textContent = r ? r.full + '. ' + r.cal + ' · ' + (r.burst ? 'отсечка по 3' : r.rpm + ' выстр/мин') + ' · магазин ' + r.mag + (r.silent ? ' · бесшумный' : SILN[r.id] ? ' · ставится глушитель' : '') + '. Выдаётся в начале боя и при возрождении.' : 'Зелёным и в заданиях — АК-74М, серым — M4A1. Глушитель и прицел меняются прямо в бою кнопкой прицела.';
}
const vm3d = () => { const c = rifleHolder.children[0]; return !!(c && c.userData.sightY != null); };
const rifleModels = {};
function showRifleModel() {
  while (rifleHolder.children.length) rifleHolder.remove(rifleHolder.children[0]);
  const rf = curRifle();
  if (!rifleModels[rf.look]) {
    let m;
    if ((rf.type === 'sniper' && rf.org !== 'BOT') || rf.look === 'val') m = buildRifle(rf.look);
    else m = buildIron(rf.look);
    const at = ARMS_AT[rf.look];
    if (at) {
      const w = new THREE.Group(); w.add(m); const arms = buildArms(at); if (m.rotation.y) arms.rotation.y = m.rotation.y; w.add(arms);
      const U = w.userData; U.muzzle = m.userData.muzzle; U.L = arms.userData.L; U.R = arms.userData.R; U.mag = m.userData.mag; U.bolt = m.userData.bolt;
      w.updateMatrixWorld(true); const lp = new V3(...at.l).multiplyScalar(1), rp = new V3(...at.r), v = new V3();
      if (U.mag) { U.magRest = U.mag.position.clone(); U.mag.getWorldPosition(v); U.magGrab = v.clone().add(new V3(0, -0.06, -0.01).multiplyScalar(m.scale.x)).sub(lp); }
      if (U.bolt) { U.boltRest = U.bolt.position.clone(); U.bolt.getWorldPosition(v); U.boltGrabL = v.clone().sub(lp).add(new V3(0.012, 0.012, 0)); U.boltGrabR = v.clone().sub(rp).add(new V3(0.01, -0.01, 0.01)); }
      U.scale = m.scale.x; U.sight = m.userData.sight; U.gun = m; U.trit = m.userData.trit; U.bip = m.userData.bip;
      m = w;
    }
    rifleModels[rf.look] = m;
  }
  const mdl = rifleModels[rf.look];
  rifleHolder.add(mdl);
  flash.position.copy(mdl.userData.muzzle); flash.scale.set(0.25, 0.25, 1);
  rifleHolder.add(flash);
  opticSync();
}

/* ---------------- эффекты: трассеры, пыль, искры ---------------- */
const PS_VS = 'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aMin;\n' +
  'uniform float uScale; uniform float uFogD; uniform float uMaxPx; uniform float uNear; varying vec3 vC; varying float vA; varying float vF;\n#include <common>\n#include <logdepthbuf_pars_vertex>\n' +
  'void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float d = max(-mv.z, 0.05);\n' +
  ' float px = aSize * uScale / d; float nf = uNear > 0.0 ? smoothstep(uNear * 0.25, uNear, d) : 1.0; gl_PointSize = aAlpha * nf <= 0.004 ? 0.0 : clamp(max(px, aMin), 0.0, uMaxPx); vC = aColor; vA = aAlpha * nf * (px > uMaxPx ? min(1.7, sqrt(px / uMaxPx)) : 1.0); vF = 1.0 - exp(-uFogD * uFogD * d * d);\n#include <logdepthbuf_vertex>\n}';
const PS_FS = 'uniform sampler2D map; uniform vec3 uFogC; uniform float uAdd; varying vec3 vC; varying float vA; varying float vF;\n#include <logdepthbuf_pars_fragment>\n' +
  'void main(){\n#include <logdepthbuf_fragment>\n vec4 t = texture2D(map, gl_PointCoord); float a = t.a * vA; vec3 c = vC * t.rgb;\n' +
  ' if (uAdd > 0.5) a *= 1.0 - vF; else c = mix(c, uFogC, vF); if (a < 0.004) discard; gl_FragColor = vec4(c, a); }';
function makePS(tex, additive, cap, near) {
  const geo = new THREE.BufferGeometry();
  const A = (n, k) => { const a = new THREE.BufferAttribute(new Float32Array(cap * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a.array; };
  const ps = { cap, head: 0, geo, pos: A('position', 3), col: A('aColor', 3), size: A('aSize', 1), alpha: A('aAlpha', 1), mn: A('aMin', 1),
    vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap), t: new Float32Array(cap), life: new Float32Array(cap), s0: new Float32Array(cap), s1: new Float32Array(cap),
    a0: new Float32Array(cap), g: new Uint8Array(cap), floor: new Float32Array(cap), on: new Uint8Array(cap), dirty: false };
  const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, uScale: { value: 500 }, uMaxPx: { value: 600 }, uNear: { value: near || 0 }, uFogC: { value: new THREE.Color() }, uFogD: { value: 0 }, uAdd: { value: additive ? 1 : 0 } },
    vertexShader: PS_VS, fragmentShader: PS_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  ps.pts = new THREE.Points(geo, mat); ps.pts.frustumCulled = false; ps.pts.renderOrder = additive ? 4 : 3; scene.add(ps.pts);
  return ps;
}
// дым и силуэты дальних бойцов — в своих буферах, чтобы частые частицы не затирали долгий дым
const PSY = { puff: makePS(puffTex, false, IS_TOUCH ? 1100 : 3000, 2.2), glow: makePS(glowTex, true, IS_TOUCH ? 1000 : 2200), smoke: makePS(puffTex, false, IS_TOUCH ? 1000 : 1800, 10), dot: makePS(puffTex, false, IS_TOUCH ? 320 : 700) };
const _pc = new THREE.Color();
function emit(ps, x, y, z, vx, vy, vz, s0, s1, life, color, a0, grav, floor, minPx) {
  const i = ps.head; ps.head = (ps.head + 1) % ps.cap;
  ps.on[i] = 1; ps.t[i] = 0; ps.life[i] = life; ps.s0[i] = s0; ps.s1[i] = s1; ps.a0[i] = a0; ps.g[i] = grav ? 1 : 0; ps.floor[i] = floor || -1e9;
  ps.pos[i * 3] = x; ps.pos[i * 3 + 1] = y; ps.pos[i * 3 + 2] = z; ps.vx[i] = vx; ps.vy[i] = vy; ps.vz[i] = vz;
  _pc.setHex(color); ps.col[i * 3] = _pc.r; ps.col[i * 3 + 1] = _pc.g; ps.col[i * 3 + 2] = _pc.b;
  ps.mn[i] = minPx || 0; ps.size[i] = s0; ps.alpha[i] = a0; ps.dirty = true;
}
function updatePS(ps, dt) {
  if (!ps.dirty && !ps.live) return;
  let live = 0;
  const P_ = ps.pos;
  for (let i = 0; i < ps.cap; i++) {
    if (!ps.on[i]) continue;
    const t = ps.t[i] += dt, k = t / ps.life[i];
    if (k >= 1) { ps.on[i] = 0; ps.alpha[i] = 0; continue; }
    live++;
    P_[i * 3] += ps.vx[i] * dt; P_[i * 3 + 1] += ps.vy[i] * dt; P_[i * 3 + 2] += ps.vz[i] * dt;
    if (ps.g[i]) { ps.vy[i] -= 9.8 * dt; if (P_[i * 3 + 1] < ps.floor[i]) { P_[i * 3 + 1] = ps.floor[i]; ps.vx[i] = ps.vy[i] = ps.vz[i] = 0; } }
    else { const dr = 1 - dt * 1.2; ps.vx[i] *= dr; ps.vy[i] *= dr; ps.vz[i] *= dr; }
    const e = 1 - (1 - k) * (1 - k);
    ps.size[i] = ps.s0[i] + (ps.s1[i] - ps.s0[i]) * e;
    ps.alpha[i] = ps.a0[i] * (1 - k) * (1 - k * 0.3);
  }
  ps.live = live; ps.dirty = false;
  const at = ps.geo.attributes;
  at.position.needsUpdate = true; at.aSize.needsUpdate = true; at.aAlpha.needsUpdate = true; at.aColor.needsUpdate = true; at.aMin.needsUpdate = true;
}
// совместимые обёртки
function fxSmoke(p, color, s0, s1, life, v, a0) { emit(PSY.smoke, p.x, p.y, p.z, v ? v.x : 0, v ? v.y : 0, v ? v.z : 0, s0, s1, life, color, a0 == null ? 0.9 : a0, 0, 0, 0); }
function fxPuff(p, color, s0, s1, life, v, a0, grav, floor, minPx) { emit(PSY.puff, p.x, p.y, p.z, v ? v.x : 0, v ? v.y : 0, v ? v.z : 0, s0, s1, life, color, a0 == null ? 0.95 : a0, grav, floor, minPx); }
function fxGlow(p, color, s0, s1, life, v, a0, grav, floor, minPx) { emit(PSY.glow, p.x, p.y, p.z, v ? v.x : 0, v ? v.y : 0, v ? v.z : 0, s0, s1, life, color, a0 == null ? 1 : a0, grav, floor, minPx); }
function spawnPuff(p, color, size, life, n, rise, spread) {
  for (let i = 0; i < n; i++) emit(PSY.puff, p.x + gauss() * spread, p.y + Math.random() * spread * 0.6, p.z + gauss() * spread, gauss() * 0.4, rise * (0.5 + Math.random()), gauss() * 0.4,
    size * 0.3, size * (0.8 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.6), color, 0.95, 0, 0, 0);
}
function spawnSpark(p, size) { emit(PSY.glow, p.x, p.y, p.z, 0, 0, 0, size, size * 1.6, 0.18, 0xffd27a, 1, 0, 0, 2); }
function updateEffects(dt) {
  updatePS(PSY.puff, dt); updatePS(PSY.glow, dt); updatePS(PSY.smoke, dt); updatePS(PSY.dot, dt);
}
function syncPS(cam) {
  const sc = renderer.domElement.height / (2 * Math.tan(cam.fov * DEG / 2));
  const mx = renderer.domElement.height * (IS_TOUCH ? 0.42 : 0.6);
  // дым — главный источник перерисовки: ограничиваем размер клубов на экране, а при просадке (разрешение на минимуме) — ещё сильнее
  const slow = DR.pr <= DR.min * 1.02 && AIM.mode === 'hip';
  for (const k in PSY) { const u = PSY[k].pts.material.uniforms; u.uScale.value = sc; u.uMaxPx.value = k === 'smoke' ? renderer.domElement.height * (IS_TOUCH ? (slow ? 0.24 : 0.32) : 0.45) : mx; u.uFogC.value.copy(scene.fog.color); u.uFogD.value = scene.fog.density; }
}

/* ---------------- звук (синтез WebAudio) ---------------- */
let AC = null, GUN = null, noiseBuf = null, windGain = null, rainGain = null, rumbleGain = null, OUT = null, MASTER = null, MUFF = null, REV = null, REVIN = null, voices = 0;
const MAXV = IS_TOUCH ? 18 : 32;
function audioInit() {
  if (!S.sound) return;
  try {
    if (!AC) {
      const ACtx = window.AudioContext || window.webkitAudioContext;
      try { AC = new ACtx({ latencyHint: 'balanced' }); } catch (e) { AC = new ACtx(); }
      // общий компрессор: без хрипа и перегрузки, когда стреляют все сразу
      OUT = AC.createDynamicsCompressor(); OUT.threshold.value = -18; OUT.knee.value = 12; OUT.ratio.value = 6; OUT.attack.value = 0.004; OUT.release.value = 0.2;
      MASTER = AC.createGain(); MASTER.gain.value = (S.vol != null ? S.vol : 0.85) * 1.35; MUFF = AC.createBiquadFilter(); MUFF.type = 'lowpass'; MUFF.frequency.value = 20000; OUT.connect(MUFF); MUFF.connect(MASTER);
      // выстрелы и взрывы — отдельной шиной мимо общего компрессора: он прижимал их к громкости шагов; на выходе ограничитель от хрипа
      GUN = AC.createDynamicsCompressor(); GUN.threshold.value = -9; GUN.knee.value = 6; GUN.ratio.value = 7; GUN.attack.value = 0.003; GUN.release.value = 0.09; GUN.connect(MUFF);
      { const lim = AC.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.06; const tr = AC.createGain(); tr.gain.value = 0.92; MASTER.connect(lim); lim.connect(tr); tr.connect(AC.destination); }
      noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const mk = (type, f, q) => { const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true; const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = AC.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(OUT); src.start(); return g; };
      // эхо открытой степи: свёртка со сгенерированным откликом
      REV = AC.createConvolver(); { const n = Math.floor(AC.sampleRate * 2.4), ir = AC.createBuffer(2, n, AC.sampleRate);
        for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.35 - 0.3 * t); d[i] = lp * Math.pow(1 - t, 2.6) * (i < AC.sampleRate * 0.04 ? i / (AC.sampleRate * 0.04) : 1); } }
        REV.buffer = ir; }
      REVIN = AC.createGain(); REVIN.gain.value = 0.55; REVIN.connect(REV); REV.connect(OUT);
      windGain = mk('bandpass', 420, 0.6); rainGain = mk('highpass', 2500, 0.5); rumbleGain = mk('lowpass', 75, 0.7);
      SND.load();
      document.addEventListener('visibilitychange', () => { if (!AC) return; if (document.hidden) AC.suspend(); else AC.resume(); });
    } else if (AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
}
// записанные звуки (js/sounds.js, всё CC0): грузятся после первого касания, до готовности играет синтез
const SND = { st: 0, raw: null, dec: {}, wait: {},
  load() {
    if (this.st) return; this.st = 1;
    const go = () => { this.raw = window.SND_DATA || {}; this.st = 2; const q = Object.keys(this.raw).filter((k) => !k.startsWith('v_')); this.all = q.reduce((a, k) => a.then(() => this.get(k)), Promise.resolve()); };
    if (window.SND_DATA) { go(); return; }
    const e = document.createElement('script'); e.src = 'js/sounds.js'; e.onload = go; e.onerror = () => { this.st = 3; }; document.head.appendChild(e);
  },
  // расшифровка одного звука; голоса — по первому требованию, чтобы не занимать память
  get(k) {
    if (this.dec[k]) return Promise.resolve(this.dec[k]); if (this.wait[k]) return this.wait[k];
    const b = this.raw && this.raw[k]; if (!b || !AC) return Promise.resolve(null);
    const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return (this.wait[k] = new Promise((ok) => { const bad = () => ok(null); try { const pr = AC.decodeAudioData(u.buffer, (buf) => {
      const d = buf.getChannelData(0); let i = 0; while (i < d.length && Math.abs(d[i]) < 0.02) i++;   // тишину кодека в начале срезаем: выстрел без задержки
      delete this.wait[k]; if (!k.startsWith('v_')) this.raw[k] = null; ok(this.dec[k] = { b: buf, off: Math.max(0, i / buf.sampleRate - 0.002) }); }, bad); if (pr && pr.catch) pr.catch(bad); } catch (e) { bad(); } }));
  },
  pick(k) { let n = 0; while (this.dec[k + n]) n++; if (!n) return null; let i = (Math.random() * n) | 0; if (n > 1 && i === this['l_' + k]) i = (i + 1) % n; this['l_' + k] = i; return this.dec[k + i]; },
  async ready() { while (this.st < 2) await new Promise((r) => setTimeout(r, 20)); await this.all; },
};
// ограничение голосов: тихие звуки отбрасываются первыми, чтобы не было заиканий
function voiceOk(gain) { if (voices >= MAXV || (voices > MAXV * 0.6 && gain < 0.12)) return false; voices++; return true; }
function noiseHit(t0, dur, type, f, gain, q, rev) {
  if (!voiceOk(gain)) return;
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; if (q) fl.Q.value = q;
  const g = AC.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
  src.connect(fl); fl.connect(g); g.connect(OUT); if (rev && REVIN) { const sg = AC.createGain(); sg.gain.value = rev; g.connect(sg); sg.connect(REVIN); } src.onended = () => { voices--; }; src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
}
function tone(t0, f, dur, gain, type, f2, rev) {
  if (!voiceOk(gain)) return;
  const o = AC.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = AC.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
  o.connect(g); g.connect(OUT); if (rev && REVIN) { const sg = AC.createGain(); sg.gain.value = rev; g.connect(sg); sg.connect(REVIN); } o.onended = () => { voices--; }; o.start(t0); o.stop(t0 + dur + 0.05);
}
let sndBudget = 0;
// параметры «голоса» оружия: ударная волна, тело, низкий гул, шипение, механика
const SHOTK = {
  ak:      { dur: 0.42, n: 0.0011, fc: 2100, tau: 0.045, f: 120, ftau: 0.05, body: 1.0, low: 0.55, hiss: 0.55, mech: 0.035 },
  mg:      { dur: 0.5,  n: 0.0014, fc: 1600, tau: 0.065, f: 92,  ftau: 0.07, body: 1.1, low: 0.75, hiss: 0.5,  mech: 0.04 },
  sniper:  { dur: 0.7,  n: 0.0018, fc: 1300, tau: 0.09,  f: 72,  ftau: 0.1,  body: 1.15, low: 0.95, hiss: 0.45, mech: 0 },
  big:     { dur: 0.95, n: 0.0024, fc: 950,  tau: 0.13,  f: 54,  ftau: 0.14, body: 1.25, low: 1.2, hiss: 0.4,  mech: 0 },
  silent:  { dur: 0.2,  n: 0,      fc: 900,  tau: 0.018, f: 190, ftau: 0.02, body: 0.45, low: 0.2, hiss: 0.25, mech: 0.03 },
  robot:   { dur: 0.45, n: 0.0012, fc: 2400, tau: 0.04,  f: 140, ftau: 0.05, body: 0.9, low: 0.5, hiss: 0.6,  mech: 0, ring: 1750 },
  robotmg: { dur: 0.5,  n: 0.0014, fc: 1700, tau: 0.06,  f: 100, ftau: 0.07, body: 1.0, low: 0.7, hiss: 0.5,  mech: 0, ring: 1250 },
  rocket:  { dur: 1.3,  n: 0.002,  fc: 600,  tau: 0.45,  f: 60,  ftau: 0.2,  body: 1.0, low: 0.7, hiss: 0.9,  mech: 0 },
};
const SBUF = {};
function mkBuf(dur, fill) {
  const n = Math.floor(AC.sampleRate * dur), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0);
  fill(d, AC.sampleRate); let m = 1e-6; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]));
  for (let i = 0; i < n; i++) d[i] /= m; return b;
}
function synthShot(P, seed) {
  return mkBuf(P.dur, (d, sr) => {
    let s0 = seed * 7919 + 13; const R = () => { s0 = (s0 * 16807) % 2147483647; return s0 / 1073741823.5 - 1; };
    const a = 1 - Math.exp(-2 * Math.PI * P.fc / sr); let l1 = 0, l2 = 0, l3 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, w = R();
      let s = P.n && t < P.n ? (1 - 2 * t / P.n) * 1.4 : 0;                            // N-волна
      l1 += (w - l1) * a; l2 += (l1 - l2) * a; l3 += (l2 - l3) * a * 0.5;
      s += (l2 * 2.6 + l3 * 3.5) * Math.exp(-t / P.tau) * (1 - Math.exp(-t / 0.0006)) * P.body;   // тело выстрела
      s += Math.sin(2 * Math.PI * P.f * t * (1 - t * 0.9)) * Math.exp(-t / P.ftau) * P.low;          // низкий удар
      s += w * Math.exp(-t / 0.005) * P.hiss;                                                        // шипение газов
      if (P.ring) s += Math.sin(2 * Math.PI * P.ring * t) * Math.exp(-t / 0.05) * 0.18;              // металл робота
      if (P.mech) { const tm = t - P.mech; if (tm > 0 && tm < 0.03) s += w * 0.3 * Math.exp(-tm / 0.004) + Math.sin(2 * Math.PI * 3100 * tm) * 0.12 * Math.exp(-tm / 0.006); }
      // хвост: отражения от увалов степи
      [0.18, 0.41, 0.77].forEach((e, k) => { const te = t - e; if (te > 0) s += l3 * 2.2 * Math.exp(-te / (0.12 + k * 0.08)) * (0.32 - k * 0.08) * P.body; });
      d[i] = s;
    }
  });
}
function shotBuf(kind) {
  if (!SBUF[kind]) SBUF[kind] = [0, 1, 2].map((k) => synthShot(SHOTK[kind], k + kind.length * 31));
  const a = SBUF[kind]; return a[(Math.random() * a.length) | 0];
}
// o: { off — начало в буфере, bus — шина, pan — сторона −1…1, gun — выстрел: не отбрасывать }
function playBuf(buf, t, gain, rate, lpF, rev, o) {
  o = o || {}; if (o.gun && voices < MAXV * 1.6) voices++; else if (!voiceOk(gain)) return;
  const s = AC.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate || 1; let node = s;
  if (lpF && lpF < 16000) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lpF; s.connect(f); node = f; }
  const gg = AC.createGain(); gg.gain.value = gain; node.connect(gg);
  if (o.pan && AC.createStereoPanner) { const pn = AC.createStereoPanner(); pn.pan.value = clamp(o.pan, -0.85, 0.85); gg.connect(pn); pn.connect(o.bus || OUT); } else gg.connect(o.bus || OUT);
  if (rev && REVIN) { const sg = AC.createGain(); sg.gain.value = rev; gg.connect(sg); sg.connect(REVIN); }
  s.onended = () => { voices--; }; s.start(t, o.off || 0); return { s, gg };
}
// откуда слышно: сторона относительно взгляда
const panOf = (p) => { if (!p) return 0; const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz); return d < 1 ? 0 : (dx * Math.cos(P.yaw) - dz * Math.sin(P.yaw)) / d * 0.75; };
const RECK = { ak: 'ak', mg: 'mg', sniper: 'sniper', big: 'big', silent: 'silent', pistol: 'pistol', shotgun: 'shotgun' };
const OWNS = [];
const shotKind = (rf, heavy, robot) => (rf ? (rf.silent ? 'silent' : rf.type === 'rocket' ? 'rocket' : rf.org === 'BOT' ? (rf.id === 'rmg' ? 'robotmg' : 'robot') : rf.g > 40 ? 'big' : rf.type === 'sniper' ? 'sniper' : rf.id === 'pkm' || rf.id === 'rpk' ? 'mg' : 'ak') : robot ? (heavy ? 'robotmg' : 'robot') : heavy ? 'mg' : 'ak');
function sndShot(power, auto) {
  if (!AC || !S.sound) return; const t = AC.currentTime, rf = curRifle(), kind = quiet(rf) ? 'silent' : shotKind(rf);
  const rk = kind === 'silent' ? 'silent' : rf.id === 'pya' ? 'pistol' : rf.id === 'saiga' ? 'shotgun' : RECK[kind], R = rk && SND.pick(rk);
  if (R) {   // запись; в очереди хвосты прошлых выстрелов быстро уходят — каждый выстрел слышен отдельно
    while (OWNS.length > 1) { const o = OWNS.shift(); o.gg.gain.setTargetAtTime(0, t, 0.05); }
    const h = playBuf(R.b, t, (kind === 'silent' ? 0.6 : 2.5) * (0.55 + power * 0.5), (rf.id === 'ak' || rf.id === 'rpk' ? 1.04 : rf.id === 'm4' ? 1.1 : rf.snd ? rf.snd : kind === 'big' ? 0.86 : 0.98) * (0.97 + Math.random() * 0.06), null, kind === 'silent' ? 0.05 : 0.4, { off: R.off, bus: GUN, gun: true });
    if (h && auto) OWNS.push(h);
  } else playBuf(shotBuf(kind), t, 1.5 * power, 0.96 + Math.random() * 0.08, null, kind === 'silent' ? 0.1 : 0.55, { bus: GUN, gun: true });
  if (rf.type !== 'rocket' && rf.type !== 'sniper') sfx('mech', 0.22);
  if (rf.type !== 'rocket' && Math.random() < (auto ? 0.4 : 0.9)) sfx('shell' + ((Math.random() * 3) | 0), 0.3, 0.32 + Math.random() * 0.2);
}
function sndShotOld(power, auto) {
  if (!AC || !S.sound) return; const t = AC.currentTime, rf = curRifle();
  const sil = quiet(rf), big = rf.g > 30;
  // хлопок дульной волны, «тело» выстрела, низкий удар, механика затвора, эхо
  noiseHit(t, 0.045, 'highpass', 2200, (sil ? 0.25 : 1.0) * power, 0, 0.5);
  noiseHit(t, auto ? 0.22 : 0.42 + power * 0.25, 'lowpass', big ? 700 : 1100, (sil ? 0.3 : 1.05) * power, 0, 0.9);
  tone(t, big ? 48 : 70, auto ? 0.16 : 0.3, (sil ? 0.2 : 0.85) * power, 'sine', 30);
  noiseHit(t + 0.004, 0.03, 'bandpass', 3400, 0.22, 4);
  if (!sil && (!auto || Math.random() < 0.35)) { noiseHit(t + 0.32, 1.6, 'lowpass', 380, 0.22 * power, 0, 0.6); noiseHit(t + 0.9, 1.4, 'lowpass', 260, 0.1 * power); }
  // гильза звякает о землю
  if (rf.type !== 'rocket' && Math.random() < (auto ? 0.4 : 0.9)) { const tc = t + 0.38 + Math.random() * 0.2; tone(tc, 3800 + Math.random() * 900, 0.06, 0.05, 'triangle', 3000); tone(tc + 0.09, 4300, 0.04, 0.03, 'triangle'); }
}
// выстрел где-то на поле: громкость и задержка по расстоянию
function sndShotFar(dist, heavy, robot, pos) {
  if (!AC || !S.sound || sndBudget > 7) return;
  const v = clamp(Math.pow(45 / (dist + 45), 0.85), 0.05, 0.95), t = AC.currentTime + dist / 343;
  if (v < 0.05 && Math.random() < 0.6) return;
  sndBudget++;
  const R = robot ? null : SND.pick(heavy ? (dist < 180 ? 'mg' : 'bigf') : dist < 60 ? 'ak' : dist < 220 ? 'akm' : 'akf');
  if (R) { playBuf(R.b, t, (dist < 60 ? 1.7 : dist < 220 ? 2.3 : 2.1) * v, (heavy && dist >= 180 ? 1.05 : 0.96) + Math.random() * 0.08, clamp(15000 / (1 + dist / 160), 1400, 15000), dist > 150 ? 0.5 : 0.25, { off: R.off, bus: GUN, pan: panOf(pos), gun: dist < 40 }); return; }
  playBuf(shotBuf(shotKind(null, heavy, robot)), t, 1.35 * v, 0.94 + Math.random() * 0.1, clamp(12000 / (1 + dist / 70), 450, 14000), dist > 150 ? 0.9 : 0.4, { bus: GUN, pan: panOf(pos) });
}
function sndCrack(v) { if (!AC || !S.sound) return; const t = AC.currentTime; noiseHit(t, 0.03, 'highpass', 3000, 0.9 * v); noiseHit(t + 0.01, 0.06, 'bandpass', 1800, 0.5 * v, 2); tone(t, 2600 + Math.random() * 1400, 0.16, 0.08 * v, 'sine', 700 + Math.random() * 300); }
function sndBolt(delay) {
  if (!AC || !S.sound) return; const t = AC.currentTime + delay;
  noiseHit(t, 0.05, 'bandpass', 2600, 0.35, 3); noiseHit(t + 0.22, 0.06, 'bandpass', 1900, 0.4, 3); noiseHit(t + 0.42, 0.05, 'bandpass', 3000, 0.35, 3);
}
function sndClick() { if (!AC || !S.sound) return; noiseHit(AC.currentTime, 0.025, 'bandpass', 3500, 0.25, 4); }
function sndImpact(kind, delay, dist) {
  if (!AC || !S.sound) return; const t = AC.currentTime + delay; const v = clamp(300 / (dist + 150), 0.08, 0.9);
  const R = kind === 'steel' && SND.pick('metal'); if (R) { playBuf(R.b, t, 0.9 * v, 1 + Math.random() * 0.15, null, 0.3, { off: R.off }); return; }
  if (kind === 'steel') { tone(t, 1250, 1.1, 0.5 * v, 'triangle'); tone(t, 1870, 0.7, 0.25 * v, 'sine'); }
  else if (kind === 'paper') noiseHit(t, 0.08, 'bandpass', 800, 0.4 * v, 1);
  else noiseHit(t, 0.18, 'lowpass', 500, 0.6 * v);
}
function say() { /* голоса ИИ отключены */ }
function sndBeep() { if (!AC || !S.sound) return; tone(AC.currentTime, 2400, 0.08, 0.12, 'square'); }

/* ---------------- лазерный целеуказатель на оружии игрока ---------------- */
function initLaser() {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  LASER.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xff2a18, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  LASER.line.frustumCulled = false; LASER.line.visible = false; scene.add(LASER.line);
  LASER.dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff3020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  LASER.dot.visible = false; scene.add(LASER.dot);
}
const IRL = new THREE.SpotLight(0xffffff, 0, 260, 0.42, 0.9, 1);
IRL.position.set(0.05, -0.06, -1.0); IRL.target.position.set(0, -0.6, -24); camera.add(IRL); camera.add(IRL.target);
function updateIR() {
  const rf = curRifle();
  const on = LASER.on && VIS.mode === 'nvg' && !HOOK.dead && started && !rf.mounted && rf.type !== 'mortar';
  IRL.intensity = lerp(IRL.intensity, on ? ((WEATHER[S.weather] || {}).dark ? 1.7 : 1.2) : 0, 0.25);
}
function toggleLaser() { LASER.on = !LASER.on; $('bLaser').classList.toggle('on', LASER.on); if (HOOK.toast) HOOK.toast(LASER.on ? 'Лазер, ИК-фонарь и подсветка прицела включены' : 'Лазер, ИК-фонарь и подсветка прицела выключены'); }
HOOK.laserOn = () => LASER.on && !HOOK.dead;
const _ld = new V3(), _lo = new V3(), _lr = new V3(), _lu = new V3();
function updateLaserBeam() {
  if (!LASER.line) initLaser();
  const rf = curRifle();
  const vis = !!(LASER.on && !HOOK.dead && started && (AIM.mode === 'hip' || (AIM.mode === 'scope' && curScope().iron)) && !rf.mounted && rf.type !== 'mortar');
  LASER.line.visible = LASER.dot.visible = vis; if (!vis) return;
  const q = camera.quaternion, p = camera.position;
  _ld.set(0, 0, -1).applyQuaternion(q); _lr.set(1, 0, 0).applyQuaternion(q); _lu.set(0, 1, 0).applyQuaternion(q);
  if ((LASER.f++ & 1) === 0) {
    let best = HOOK.rayUnits ? HOOK.rayUnits(p, _ld, 500) : Infinity;
    const tr = marchTerrain(p, _ld, Math.min(best, 500)); if (tr < best) best = tr;
    LASER.d = best < 500 ? best : 500;
  }
  rifleHolder.updateMatrixWorld(true); flash.getWorldPosition(_lo);
  if (_lo.distanceTo(p) > 2) { const k = 1 - AIM.blend * 0.85; _lo.copy(p).addScaledVector(_ld, 0.6).addScaledVector(_lr, 0.1 * k).addScaledVector(_lu, -0.11 * k); }
  const hx = p.x + _ld.x * LASER.d, hy = p.y + _ld.y * LASER.d, hz = p.z + _ld.z * LASER.d;
  const a = LASER.line.geometry.attributes.position.array; a[0] = _lo.x; a[1] = _lo.y; a[2] = _lo.z; a[3] = hx; a[4] = hy; a[5] = hz;
  LASER.line.geometry.attributes.position.needsUpdate = true;
  const night = !!(WEATHER[S.weather] && WEATHER[S.weather].night);
  LASER.line.material.opacity = night ? 0.8 : 0.22; LASER.dot.material.opacity = night ? 1 : 0.85;
  LASER.dot.position.set(hx - _ld.x * 0.05, hy - _ld.y * 0.05, hz - _ld.z * 0.05);
  const sz = 0.05 + LASER.d * 0.0065; LASER.dot.scale.set(sz, sz, 1);
}

/* ---------------- игрок ---------------- */
let landDip = 0;
const P = { x: 0, z: 0.6, yaw: 0, pitch: 0.01, stance: 0, eye: 1.62, moving: 0, bob: 0, jy: 0, vy: 0, runLock: false, lean: 0, leanV: 0 };
function setLean(d) { P.lean = P.lean === d ? 0 : d; $('bLeanL').classList.toggle('on', P.lean === -1); $('bLeanR').classList.toggle('on', P.lean === 1); }
// перелезание через мешки, заборчики, низкие стенки: кнопкой «Прыжок» или с разбега
const VLT = { t: 0, on: false, hold: 0 };
const vaultAhead = (run) => (HOOK.vault && P.jy <= 0 && P.stance < 2 && !P.vault && !HOOK.dead && !curRifle().mounted && !(HOOK.noJump && HOOK.noJump()) ? HOOK.vault(-Math.sin(P.yaw), -Math.cos(P.yaw), run) : null);
function vaultGo(v) {
  if (AIM.mode !== 'hip') setAim('hip');
  if (P.stance) setStance(0);
  P.vault = { t: 0, T: 0.5 + v.h * 0.3, x0: P.x, z0: P.z, x1: v.x, z1: v.z, h: v.h, y0: terrainH(P.x, P.z), y1: terrainH(v.x, v.z) }; sfx('rustle', 0.45);
}
function vaultTick(dt, run) {
  const v = P.vault;
  if (v) {
    if (HOOK.dead) { P.vault = null; P.jy = 0; const k = v.t > v.T / 2; P.x = k ? v.x1 : v.x0; P.z = k ? v.z1 : v.z0; return true; }
    v.t += dt; const k = Math.min(1, v.t / v.T), e = k * k * (3 - 2 * k);
    P.x = lerp(v.x0, v.x1, e); P.z = lerp(v.z0, v.z1, e); P.jy = lerp(v.y0, v.y1, Math.min(1, e * 1.35)) - terrainH(P.x, P.z) + Math.sin(Math.PI * Math.min(1, k * 1.02)) * v.h * 0.72; P.vy = 0;
    if (k >= 1) { P.vault = null; P.jy = 0; landDip = 0.12; if (HOOK.land) HOOK.land(); }
    return true;
  }
  if ((VLT.t -= dt) <= 0) {
    VLT.t = run ? 0.06 : 0.2; const a = vaultAhead(run);
    if (!!a !== VLT.on) { VLT.on = !!a; const b = $('bJump'); b.classList.toggle('on', VLT.on); b.querySelector('span').textContent = VLT.on ? (a.out ? 'ВЫЛЕЗТЬ' : 'ПЕРЕЛЕЗТЬ') : 'ПРЫЖОК'; }
    if (a && run && !a.out) { vaultGo(a); return true; }
  }
  return false;
}
function jump() {
  if (HOOK.dead || P.vault || P.jy > 0.01 || curRifle().mounted || (HOOK.noJump && HOOK.noJump())) return;
  { const v = vaultAhead(); if (v) { vaultGo(v); return; } }
  if (P.stance) { setStance(P.stance); return; }   // сидя и лёжа кнопка поднимает на ноги
  if (AIM.mode !== 'hip') setAim('hip');
  P.vy = P.robot ? 9.6 : 6.9; P.jy = 0.001;
}
const STANCE = [
  { eye: 1.62, speed: 3.6, sway: 3.0, tremor: 0.55, kick: 1.6, name: 'Стоя' },
  { eye: 1.0,  speed: 1.7, sway: 1.6, tremor: 0.32, kick: 1.2, name: 'Сидя' },
  { eye: 0.3, speed: 0.7, sway: 0.45, tremor: 0.1, kick: 0.6, name: 'Лёжа' },
];
const RSTANCE = [
  { eye: 2.15, speed: 4.2, sway: 0.9, tremor: 0.12, kick: 0.9, name: 'Стоя' },
  { eye: 1.6,  speed: 2.2, sway: 0.6, tremor: 0.1,  kick: 0.7, name: 'Присед' },
  { eye: 1.15, speed: 0.9, sway: 0.4, tremor: 0.08, kick: 0.5, name: 'На колене' },
];
const stOf = () => (P.robot ? RSTANCE : STANCE)[P.stance];
const AIM = { mode: 'hip', zoom: 4, binoZoom: 10, blend: 0 };     // hip | scope | bino
const BR = { hold: false, stamina: 1, factor: 1, gasp: 0, phase: 0 };
const REC = { k: 0, v: 0 };
const SW = { x: 0, y: 0 };
let cycleT = 0, reloadT = 0, simT = 0;
const STATS = { shots: 0, hits: 0, points: 0 };
const input = { mx: 0, my: 0, keys: {} };

// Подкат: «СИДЯ» на бегу — рывок по земле 0,75 с, стрелять можно, в конце остаётесь на колене
function slideGo() {
  if (!(P.sprint || P.gunRun) || P.stance || P.vault || P.slide || P.jy > 0.01 || P.vy > 0 || HOOK.dead || HOOK.chute || simT < (P.slideC || 0)) return false;
  P.slide = { t: 0, T: 0.75, yaw: P.yaw, v: P.robot ? 9.5 : 8.6 }; P.slideC = simT + 1.6; P.stance = 1;
  $('bCrouch').classList.add('on'); $('bProne').classList.remove('on'); sfx('rustle', 0.9); sfx('rustle', 0.6, 0.15);
  const f = new V3(P.x, terrainH(P.x, P.z) + 0.1, P.z); for (let i = 0; i < 3; i++) fxPuff(f, 0xa89a7c, 0.3, 1.3, 0.9, new V3((Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2), 0.35);
  return true;
}
function slideTick(dt) {
  const S0 = P.slide; if (!S0) return null;
  S0.t += dt; if (S0.t >= S0.T || P.stance !== 1 || P.vault || HOOK.dead) { P.slide = null; return null; }
  const k = S0.t / S0.T, a = S0.yaw - P.yaw;   // скользим туда, куда бежали; взгляд свободен
  return { mx: -Math.sin(a), my: Math.cos(a), sp: lerp(S0.v, 2.2, k * k) };
}
function setStance(s) {
  if (HOOK.inVeh && HOOK.inVeh()) return;
  if (s === 1 && slideGo()) return;
  P.stance = P.stance === s ? 0 : s;
  $('bCrouch').classList.toggle('on', P.stance === 1);
  $('bProne').classList.toggle('on', P.stance === 2);
}
function fovFor(mode) {
  if (mode === 'scope') return 30 / AIM.zoom;
  if (mode === 'bino') return 70 / AIM.binoZoom;
  return S.fov || 65;
}
function setAim(mode) {
  if (AIM.mode === mode) mode = 'hip';
  if (mode !== 'hip' && HOOK.noFire && HOOK.noFire()) mode = 'hip';
  if (mode === 'scope' && curRifle().type === 'mortar') mode = 'hip';
  AIM.mode = mode; opticSync();
  const sc = curScope();
  if (mode === 'scope') { const st = curTur(); AIM.zoom = st.zoom || sc.min; }
  $('bScope').classList.toggle('on', mode === 'scope'); $('bScopeL').classList.toggle('on', mode === 'scope');
  $('bBino').classList.toggle('on', mode === 'bino');
  document.body.classList.toggle('aiming', mode !== 'hip');
  rifleHolder.visible = mode === 'hip' || (mode === 'scope' && !!sc.iron);
  if (sc.thermal && mode === 'scope') { VIS.prev = VIS.mode; setVision('thermal'); }
  else if (VIS.prev != null && mode !== 'scope') { setVision(VIS.prev); VIS.prev = null; }
  updateAimUI();
}
function updateAimUI() {
  const m = AIM.mode, sc = curScope();
  const mortar = curRifle().type === 'mortar';
  $('tur').hidden = (m !== 'scope' || !!sc.rocket || !!sc.veh) && !mortar;
  $('tur').classList.toggle('iron', !!sc.iron || mortar);
  if (HOOK.aimUI) HOOK.aimUI(m);
  $('bBreath').hidden = m !== 'scope' || !!P.robot;
  $('stamina').hidden = m !== 'scope';
  const zoomable = (m === 'scope' && sc.max > sc.min) || m === 'bino';
  $('zoom').hidden = !zoomable;
  $('weapon').hidden = m === 'scope';
  $('bFire').querySelector('span').textContent = m === 'bino' ? 'ЛАЗЕР' : 'ОГОНЬ';
  updateZoomUI(); updateTurUI();
}
function setZoomFrac(f) {
  f = clamp(f, 0, 1);
  if (AIM.mode === 'bino') AIM.binoZoom = Math.round(lerp(7, 25, f) * 2) / 2;
  else { const sc = curScope(); AIM.zoom = Math.round(lerp(sc.min, sc.max, f) * 2) / 2; curTur().zoom = AIM.zoom; }
  updateZoomUI();
}
function zoomFrac() {
  if (AIM.mode === 'bino') return (AIM.binoZoom - 7) / 18;
  const sc = curScope(); return sc.max > sc.min ? (AIM.zoom - sc.min) / (sc.max - sc.min) : 0;
}
function updateZoomUI() {
  const f = zoomFrac(), h = 170 - 24 - 24;
  $('zoomKnob').style.top = (12 + (1 - f) * h) + 'px';
  $('zoomTxt').textContent = (AIM.mode === 'bino' ? AIM.binoZoom : AIM.zoom).toFixed(AIM.mode === 'bino' ? 0 : 1).replace('.0', '') + '×';
}
function fmt(v, d) { return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d); }
function updateTurUI() {
  const sc = curScope(), st = curTur();
  if (curRifle().type === 'mortar' && HOOK.mortarInfo) { const mi = HOOK.mortarInfo(); $('turE').textContent = 'ДАЛЬН ' + mi.range; $('turW').textContent = mi.tof + ' с'; $('turU').textContent = 'м'; return; }
  if (sc.iron) {
    $('turE').textContent = 'ПРИЦЕЛ ' + st.drum;
    $('turW').textContent = (st.drum * 100) + ' м';
  } else if (sc.unit === 'thou') {
    $('turE').textContent = 'ПРИЦЕЛ ' + st.drum;
    $('turW').textContent = 'БОК ' + fmt(st.w * sc.click, 1);
  } else {
    const d = sc.unit === 'moa' ? 2 : 1;
    $('turE').textContent = 'ВЕРТ ' + fmt(st.e * sc.click, d);
    $('turW').textContent = 'ГОР ' + fmt(st.w * sc.click, d);
  }
  $('turU').textContent = UNAME[sc.unit];
}
function turretStep(t) {
  const sc = curScope(), st = curTur();
  if (curRifle().type === 'mortar') { if (HOOK.mortarAdj && (t === 'e+' || t === 'e-')) HOOK.mortarAdj(t === 'e+' ? 25 : -25); if (HOOK.mortarAdj && t === '0') HOOK.mortarAdj(0); sndClick(); updateTurUI(); return; }
  if (t === '0') { st.e = 0; st.w = 0; st.drum = 1; }
  else if (t === 'e+' || t === 'e-') {
    const d = t === 'e+' ? 1 : -1;
    if (sc.rocket) return;
    if (sc.unit === 'thou') st.drum = clamp(st.drum + d, 1, sc.drumMax || 10);
    else st.e = clamp(st.e + d, -Math.round(2 / sc.click), Math.round(sc.maxE / sc.click));
  } else {
    const d = t === 'w+' ? 1 : -1;
    if (!sc.maxW) return;
    st.w = clamp(st.w + d, -Math.round(sc.maxW / sc.click), Math.round(sc.maxW / sc.click));
  }
  sndClick(); updateTurUI();
}

function updateWeaponUI() {
  const rf = curRifle(), st = curTur();
  $('wName').textContent = rf.name;
  $('wCal').textContent = rf.cal + ' · ' + scopeOf(rf).name;
  $('wAmmo').textContent = reloadT > 0 ? '···' : ammoText(rf, st);
  if (!$('wList').hidden) renderWeaponList();
}
function ammoText(rf, st) { return rf.type === 'rocket' ? st.ammo + ' + ' + (st.reserve == null ? '∞' : st.reserve) : st.ammo + '/' + rf.mag + (st.mags != null ? ' · ' + st.mags : ''); }
// переводчик огня: одиночный / автоматический (как в Squad/Arma); у ПКМ — только автомат
const canSel = (rf) => (rf.type === 'auto' && !rf.mounted && rf.org !== 'BOT' && rf.id !== 'pkm' && !rf.semiOnly) || !!rf.alt;
function toggleFireMode() {
  const rf = curRifle(), st = curTur(); if (!canSel(rf) || HOOK.dead) return;
  if (rf.alt) { if (HOOK.vehGunSwap) HOOK.vehGunSwap(); return; }   // БТР: КПВТ ⇄ ПКТ
  st.one = !st.one; sfx('sel', 0.7); sfx('gear1', 0.3, 0.03); VM.selT = 1;
  if (HOOK.toast) HOOK.toast(st.one ? 'Переводчик: одиночный огонь' : rf.burst ? 'Переводчик: отсечка по 3 выстрела' : 'Переводчик: автоматический огонь');
  updateWeaponUI(); updateModeBtn();
}
function updateModeBtn() { const b = $('bMode'); if (!b) return; const rf = curRifle(); b.hidden = !canSel(rf); if (!b.hidden && rf.alt) { $('modeTxt').textContent = rf.id === 'kpvt' ? 'КПВТ' : rf.id === '2a42' ? '30 ММ' : 'ПКТ'; b.classList.toggle('on', rf.id !== 'pkt'); return; } if (!b.hidden) { $('modeTxt').textContent = curTur().one ? 'ОДИН.' : rf.burst ? 'ПО 3' : 'АВТ.'; b.classList.toggle('on', !curTur().one); } }
let wlT = 0;
function weaponChoices() {
  const l = HOOK.weapons ? HOOK.weapons() : null; if (l) return l;
  const a = []; RIFLES.forEach((r, i) => { if (!r.mounted && r.org !== 'BOT') a.push(i); }); return a;
}
function renderWeaponList() {
  const el = $('wList'); el.innerHTML = '';
  weaponChoices().forEach((i, n) => {
    const r = RIFLES[i], st = TUR[r.id], b = document.createElement('button'); b.type = 'button'; b.className = 'wi' + (i === S.rifle ? ' on' : '');
    b.innerHTML = '<span class="k">' + (n + 1) + '</span><span class="n">' + r.name + '</span><span class="s">' + scopeOf(r).name + '</span><span class="a">' + ammoText(r, st) + '</span>';
    b.dataset.i = i;
    el.appendChild(b);
  });
}
// прокрутка списка пальцем: потянул — листается, коротко нажал — выбрал
(function () {
  const el = $('wList'); let id = null, y0 = 0, st0 = 0, moved = false, item = null;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); id = e.pointerId; y0 = e.clientY; st0 = el.scrollTop; moved = false; item = e.target.closest('.wi'); try { el.setPointerCapture(id); } catch (err) { /* ignore */ } clearTimeout(wlT); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const dy = e.clientY - y0; if (Math.abs(dy) > 7) moved = true; if (moved) el.scrollTop = st0 - dy; });
  const up = (e) => { if (e.pointerId !== id) return; id = null; if (!moved && item && item.dataset.i != null) { selectRifle(+item.dataset.i); el.hidden = true; return; } wlT = setTimeout(() => { el.hidden = true; }, 7000); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.stopPropagation(); el.scrollTop += e.deltaY; clearTimeout(wlT); wlT = setTimeout(() => { el.hidden = true; }, 7000); }, { passive: true });
})();
function toggleWeaponList() {
  const el = $('wList'); if (!el.hidden) { el.hidden = true; return; }
  if (HOOK.canSwitch && !HOOK.canSwitch()) return;
  renderWeaponList(); el.hidden = false; clearTimeout(wlT); wlT = setTimeout(() => { el.hidden = true; }, 7000);
}
document.addEventListener('pointerdown', (e) => {
  if (!$('wList').hidden && !e.target.closest('#wList,#weapon')) $('wList').hidden = true;
  if (!$('morePanel').hidden && !e.target.closest('#morePanel,#bMore')) $('morePanel').hidden = true;
}, true);
function selectRifle(i) {
  if (HOOK.dead) return;
  if (i === S.rifle && rifleModels[curRifle().look]) return;
  S.rifle = (i + RIFLES.length) % RIFLES.length; save();
  cycleT = 0.6; reloadT = 0; VM.draw = 1; VM.act = null; sfx('rustle', 0.35); sfx('click', 0.4, 0.3);
  const m = AIM.mode; AIM.mode = 'hip'; showRifleModel(); if (m !== 'hip') setAim(m); else setAim('hip');
  updateWeaponUI(); updateTurUI(); updateModeBtn();
}
let reloadDur = 1;
function reload() {
  const rf = curRifle(), st = curTur();
  if (reloadT > 0 || st.ammo === rf.mag || HOOK.dead) return;
  if (st.reserve === 0) return;
  if (st.mags === 0) { if (HOOK.noAmmo) HOOK.noAmmo(); return; }
  if (VM.act) return;
  if (HOOK.battle && SS.VOICE && !rf.mounted) { if (st.mags === 1) SS.VOICE.shout('lastmag', null, { cd: 30 }); else if (Math.random() < 0.35) SS.VOICE.shout('reload', null, { cd: 20 }); }
  VM.empty = st.ammo <= 0;
  reloadT = (rf.rel ? rf.rel : rf.type === 'rocket' ? 3.6 : rf.id === 'pkm' ? 5.5 : rf.type === 'auto' ? (VM.empty ? 2.7 : 2.2) : rf.semi ? 2.8 : 3.2) * (1 + 0.22 * (HOOK.armW || 0));   // ранена рука — дольше
  reloadDur = reloadT; VM.evs = reloadEvents(rf, VM.empty);
  if (AIM.mode !== 'hip' && rf.type !== 'rocket') setAim('hip');
  updateWeaponUI();
}

/* ---------------- пули ---------------- */
const bullets = [];
const bulletMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0045, 0.035, 8), new THREE.MeshLambertMaterial({ color: 0xc27a3a }));
bulletMesh.geometry.rotateX(Math.PI / 2); bulletMesh.visible = false; bulletMesh.scale.setScalar(3); scene.add(bulletMesh);
const BCAM = { b: null, hold: 0 };

const _tmp = new V3(), _tmp2 = new V3();
function aimedTarget(origin, dir) {
  let best = null, bestA = 0.02;
  for (const T of targets) {
    _tmp.subVectors(T.c, origin); const d = _tmp.length(); if (d < 5) continue;
    const a = Math.acos(clamp(_tmp.dot(dir) / d, -1, 1));
    if (a < bestA) { bestA = a; best = T; }
  }
  return best;
}
const tracerMats = {};
function spawnBullet(o) {
  if (window.__bl && o.player) window.__bl.push(o.dir.clone());   // журнал выстрелов для тестов
  if (bullets.length > 260) return null;
  const d = o.dir;
  const b = {
    rf: o.rf, team: o.team || 'h', player: !!o.player, owner: o.owner || null,
    p: o.origin.clone(), v: d.clone().multiplyScalar(o.mv), t: 0, right: o.rico ? new V3() : new V3(-d.z, 0, d.x).normalize(),
    last: o.origin.clone(), cur: o.origin.clone(), alive: true, aim: o.aim || null, aimPass: null, paper: new Set(), reported: !o.player,
    origin: o.origin.clone(), trail: [], acc: 0, aimDir: (o.aimDir || d).clone(), dt: o.dt || 0.001, rico: !!o.rico,
  };
  if (o.tracer) { b.tc = o.tracer; b.fxp = o.origin.clone(); }
  bullets.push(b);
  return b;
}
const BURST = { n: 0, left: 0 };   // M16A4: короткое нажатие — всё равно три выстрела
function fire() {
  audioInit();
  if (FL.on || Math.abs(FL.y) > 0.05) { freeLook(false); FL.y = 0; FL.p = 0; }
  if (AIM.mode === 'bino') { laser(); return; }
  if (HOOK.dead || (HOOK.noFire && HOOK.noFire())) return;
  const rf = curRifle(), st = curTur();
  if (rf.type === 'mortar') { if (cycleT > 0) return; cycleT = rf.cycle; if (HOOK.fireMortar) HOOK.fireMortar(); return; }
  if (reloadT > 0 || VM.act || VM.draw > 0.35) return;
  if (st.ammo <= 0) { if (rf.type !== 'auto' || !fireHeld || cycleT <= 0) { if (rf.type !== 'rocket') sfx('dry', 0.6); reload(); } return; }
  if (cycleT > 0) { if (rf.type === 'sniper' && !rf.semi) sndClick(); return; }
  // огонь на бегу: оружие вскидывается за ~0,1 с, бежим чуть медленнее, разброс больше
  if (P.sprint || VM.spr > 0.4) { if (!P.vault) { P.gunT = 0.9; if (rf.type !== 'auto' || rf.semiOnly || st.one || rf.burst) P.fireQ = 0.45; } return; }
  if (P.gunRun) P.gunT = 0.9;
  if (rf.burst && !st.one) { if (!fireHeld) BURST.n = 0; if (BURST.n >= rf.burst) return; BURST.n++; }
  st.ammo--; cycleT = rf.type === 'auto' ? 60 / rf.rpm : rf.type === 'rocket' ? 0.6 : rf.cycle;
  const hush = quiet(rf); if (HOOK.fired) HOOK.fired(hush);
  STATS.shots++;
  const q = camera.quaternion;
  const dir = new V3(0, 0, -1).applyQuaternion(q), up = new V3(0, 1, 0).applyQuaternion(q), right = new V3(1, 0, 0).applyQuaternion(q);
  const origin = camera.position.clone().addScaledVector(up, -rf.sh).addScaledVector(dir, 0.5);
  const hipK = AIM.mode === 'hip' && !rf.veh ? (rf.type === 'sniper' ? 3 : 1.6) * (LASER.on ? 0.65 : 1) * (P.gunRun ? 1.9 : P.slide ? 1.4 : 1) : 1;
  const disp = rf.disp * hipK * (rf.type === 'auto' && P.stance === 2 ? 0.6 : 1) * 0.001 * (HOOK.dispMul || 1);
  if (S.vibro && navigator.vibrate) { try { navigator.vibrate(rf.type === 'auto' ? 7 : 18); } catch (e) { /* ignore */ } }
  const d = dir.clone();
  const ae = HOOK.autoElev ? HOOK.autoElev(dir, rf) : 0;
  if (rf.agl && P.stance === 0 && !rf.veh) { st.ammo++; cycleT = 0.5; if (HOOK.say) HOOK.say('АГС: только лёжа или с колена — разверните станок'); return; }
  if (rf.type === 'rocket' || rf.agl) {
    d.applyAxisAngle(right, gauss() * disp + ae); d.applyAxisAngle(up, gauss() * disp);
    if (rf.atgm && HOOK.launchPtrk) { HOOK.launchPtrk(camera.position.clone().addScaledVector(up, -0.07).addScaledVector(dir, 0.9), d); REC.v += 0.2; flash.material.opacity = 1; updateWeaponUI(); return; }
    if (rf.agl && HOOK.launchGL) { const o = camera.position.clone().addScaledVector(up, -0.15).addScaledVector(dir, 0.8); HOOK.launchGL(o, d, HOOK.playerTeam || 'h', true, rf.mv); sfx('click', 0.4); SHAKE.a += 0.01; REC.v += 0.12; flash.material.opacity = 1; updateWeaponUI(); return; }
    if (rf.gl && HOOK.launchGL) { const o = camera.position.clone().addScaledVector(up, -0.1).addScaledVector(dir, 0.7); HOOK.launchGL(o, d, HOOK.playerTeam || 'h', true); sfx('click', 0.6); REC.v += 0.3; flash.material.opacity = 0.6; updateWeaponUI(); return; }
    if (HOOK.launchRocket) HOOK.launchRocket(camera.position.clone().addScaledVector(up, -0.07).addScaledVector(dir, 0.9), d, HOOK.playerTeam || 'h', true, !!rf.smoke);
    REC.v += 0.5 * rf.recoil;
    flash.material.opacity = 1;
    updateWeaponUI();
    return;
  }
  const el = zeroAngle(rf) + elevRad() + gauss() * disp + ae;
  const wd = windRad() + gauss() * disp;
  d.applyAxisAngle(right, el); d.applyAxisAngle(up, -wd);
  const mv = mvNow(rf) * (supOn(rf) ? 0.95 : 1) + gauss() * 2.5;
  const auto = rf.type === 'auto';
  const tr = S.tracers && (!auto || STATS.shots % (rf.id === 'pkm' || rf.id === 'kpvt' ? 2 : 3) === 0) ? (rf.veh ? 0xff5a26 : 0xff9a3c) : 0;
  const b = spawnBullet({ team: HOOK.playerTeam || 'h', player: true, rf, origin, dir: d, mv, tracer: tr, aim: aimedTarget(origin, dir), aimDir: dir });
  if (rf.pellets) for (let i = 1; i < rf.pellets; i++) { const dp = d.clone(); dp.applyAxisAngle(right, gauss() * rf.pelSpread * 0.001); dp.applyAxisAngle(up, gauss() * rf.pelSpread * 0.001); spawnBullet({ team: HOOK.playerTeam || 'h', player: true, rf, origin, dir: dp, mv: mv + gauss() * 8, tracer: 0 }); }
  // отдача, звук, вспышка
  const sk = stOf().kick * rf.recoil * (rf.veh ? 0.45 : supOn(rf) ? 0.86 : 1);   // турель техники держит отдачу
  const rk = 0.4 + 0.6 * REST.k;
  REC.v += 0.75 * sk * (auto ? 0.6 : 1) * rk;
  P.yaw += gauss() * (auto ? 0.0012 : 0.0025) * sk * (P.stance === 2 ? 0.4 : 1) * rk;
  if (hush && SND.dec.silent0) sndShot(rf.silent ? 0.7 : 0.7 + rf.recoil * 0.4, auto);
  else if (hush) { if (AC && S.sound) { noiseHit(AC.currentTime, 0.08, 'bandpass', 1800, 0.35, 1.5); noiseHit(AC.currentTime + 0.02, 0.12, 'lowpass', 600, 0.25); } }
  else sndShot(clamp(0.55 + rf.recoil * 0.25, 0.45, 1), auto);
  // мощь оружия: тряска и пороховой дым у дула
  SHAKE.a += (auto ? 0.0025 : 0.006) + rf.recoil * (auto ? 0.002 : 0.006);
  if (rf.type !== 'rocket' && !rf.veh) ejectCasing();
  BRL.n++; BRL.last = simT; PUNCH = Math.min(1.5, PUNCH + (auto ? 0.35 : 1) * (0.5 + rf.recoil * 0.5));
  if (!hush) { const mz2 = camera.position.clone().addScaledVector(dir, 1.6).addScaledVector(up, -0.12); fxPuff(mz2, 0xe2ddd2, 0.12, 0.9 + rf.recoil * 0.6, 0.9, dir.clone().multiplyScalar(2.2), 0.22); }
  if (!hush && (!auto || STATS.shots % 3 === 0)) { const mz = camera.position.clone().addScaledVector(dir, 1.4).addScaledVector(up, -0.15); fxPuff(mz, 0xd8d4cc, 0.15, 0.9 + rf.recoil * 0.4, 1.2, dir.clone().multiplyScalar(1.5).add(new V3(0, 0.4, 0)), 0.35); }

  flash.material.opacity = hush ? 0 : 1;
  if (P.stance === 2 && (!auto || STATS.shots % 4 === 0)) { const mp = camera.position.clone().addScaledVector(dir, 1.2); mp.y = terrainH(mp.x, mp.z) + 0.05; spawnPuff(mp, 0xa89a7c, 0.9 * rf.recoil, 1.2, auto ? 2 : 4, 0.4, 0.3); }
  if (b && S.bcam && rf.type === 'sniper' && b.aim && b.aim.D >= 250 && !BCAM.b) { BCAM.b = b; BCAM.hold = 0; }
  updateWeaponUI();
}
function updateBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    if (b.alive) {
      b.acc += dt;
      const DT = b.dt;
      while (b.acc >= DT && b.alive) { b.acc -= DT; stepBullet(b, DT); }
      if (b.alive && (b.t > 8 || b.cur.y < -100)) killBullet(b, null);
    }
    if (b.tc && b.alive) {
      // трассер: цепочка коротко живущих светящихся частиц от прошлого кадра до текущего
      const L = b.fxp.distanceTo(b.cur), n = Math.min(5, 1 + Math.floor(L / 6));
      const px = AIM.mode === 'hip' ? 3.2 : 4.5, sz = b.rf.g > 30 ? 0.35 : 0.22;
      for (let k = 1; k <= n; k++) { const f = k / n; emit(PSY.glow, lerp(b.fxp.x, b.cur.x, f), lerp(b.fxp.y, b.cur.y, f), lerp(b.fxp.z, b.cur.z, f), 0, 0, 0, sz, sz * 0.5, 0.11, b.tc, 1, 0, 0, px * (b.player ? 1 : 0.85)); }
      b.fxp.copy(b.cur);
    }
    if (!b.alive && BCAM.b !== b) bullets.splice(i, 1);
  }
}
const _A = [0, 0, 0];
function stepBullet(b, dt) {
  const rf = b.rf, bc = rf.bc * 703.07;
  const w = windAt(b.p.z, simT);
  const wx = w[0], wz = w[1];
  const v = b.v;
  accel(v.x, v.y, v.z, wx, wz, COND.rho, COND.snd, bc, _A);
  const hx = v.x + _A[0] * dt * 0.5, hy = v.y + _A[1] * dt * 0.5, hz = v.z + _A[2] * dt * 0.5;
  accel(hx, hy, hz, wx, wz, COND.rho, COND.snd, bc, _A);
  const nx = v.x + _A[0] * dt, ny = v.y + _A[1] * dt, nz = v.z + _A[2] * dt;
  b.p.x += (v.x + nx) * 0.5 * dt; b.p.y += (v.y + ny) * 0.5 * dt; b.p.z += (v.z + nz) * 0.5 * dt;
  v.set(nx, ny, nz);
  b.t += dt;
  const dr = spinDrift(rf, b.t);
  b.cur.set(b.p.x + b.right.x * dr, b.p.y, b.p.z + b.right.z * dr);
  collide(b, b.last, b.cur);
  b.last.copy(b.cur);
}
function collide(b, p0, p1) {
  if (!HOOK.battle) for (const T of targets) {
    const d0 = (p0.x - T.c.x) * T.n.x + (p0.z - T.c.z) * T.n.z;
    const d1 = (p1.x - T.c.x) * T.n.x + (p1.z - T.c.z) * T.n.z;
    if (d0 > 0 && d1 <= 0) {
      const f = d0 / (d0 - d1);
      const px = p0.x + (p1.x - p0.x) * f, py = p0.y + (p1.y - p0.y) * f, pz = p0.z + (p1.z - p0.z) * f;
      const a = (px - T.c.x) * T.u.x + (pz - T.c.z) * T.u.z, bb = py - T.c.y;
      if (T === b.aim && !b.aimPass) b.aimPass = { a, b: bb, t: b.t, v: b.v.length() };
      if (T.kind === 'ring') {
        if (Math.abs(a) <= T.S && Math.abs(bb) <= T.S && !b.paper.has(T)) { b.paper.add(T); hitRing(b, T, a, bb, new V3(px, py, pz)); }
      } else if (T.kind === 'steel') {
        const ly = bb + 0.735;
        if (Math.abs(a) < 0.3 && ly > -0.05 && ly < 1.55 && inPoly(a, ly, SIL)) { hitSteel(b, T, a, ly, new V3(px, py, pz)); return; }
      }
    }
  }
  let best = HOOK.collide ? HOOK.collide(b, p0, p1) : null;
  const g1 = terrainH(p1.x, p1.z);
  if (p1.y <= g1 && !(best && best.pit)) {
    const gb = terrainG(p0.x, p0.z), g0 = p0.y >= gb ? gb : terrainH(p0.x, p0.z);
    const e0 = p0.y - g0, e1 = p1.y - g1, f = e0 > 0 ? e0 / (e0 - e1) : 0;
    if (!best || f < best.t) best = { t: f, fn: () => groundHit(b, new V3(lerp(p0.x, p1.x, f), lerp(p0.y, p1.y, f), lerp(p0.z, p1.z, f))) };
  }
  if (best) {
    // осколочно-фугасный снаряд (30 мм): разрыв в точке встречи
    if (b.rf.he && HOOK.heBurst) { const f = best.t; b.alive = false; HOOK.heBurst(new V3(lerp(p0.x, p1.x, f), lerp(p0.y, p1.y, f), lerp(p0.z, p1.z, f)), b); if (best.veh) best.fn(); return; }
    best.fn();
  }
}
// рикошет от земли при пологом угле встречи
function groundHit(b, pt) {
  const v = b.v, sp = v.length();
  const sinI = -v.y / sp;
  if (!b.rico && sp > 250 && sinI < 0.13 && Math.random() < 0.55) {
    b.rico = true; b.right.set(0, 0, 0);
    const k = 0.5 + Math.random() * 0.15;
    v.set(v.x * k, Math.abs(v.y) * (0.25 + Math.random() * 0.4) + sp * 0.02 * Math.random(), v.z * k);
    v.applyAxisAngle(new V3(0, 1, 0), gauss() * 0.12);
    pt.y += 0.03; b.p.copy(pt); b.cur.copy(pt); b.last.copy(pt);
    spawnPuff(pt, 0x9b8a68, 0.35 + b.rf.g * 0.01, 1.0, b.player ? 3 : 1, 0.4, 0.1);
    return;
  }
  killBullet(b, pt);
}
function targetSeg(p0, p1) {
  if (HOOK.battle) return null;
  for (const T of targets) {
    const d0 = (p0.x - T.c.x) * T.n.x + (p0.z - T.c.z) * T.n.z, d1 = (p1.x - T.c.x) * T.n.x + (p1.z - T.c.z) * T.n.z;
    if (d0 > 0 && d1 <= 0) {
      const f = d0 / (d0 - d1), pt = new V3().lerpVectors(p0, p1, f);
      const a = (pt.x - T.c.x) * T.u.x + (pt.z - T.c.z) * T.u.z, bb = pt.y - T.c.y;
      const inside = T.kind === 'ring' ? Math.abs(a) <= T.S && Math.abs(bb) <= T.S : (Math.abs(a) < 0.3 && bb + 0.735 > 0 && bb + 0.735 < 1.5 && inPoly(a, bb + 0.735, SIL));
      if (inside) return { T, a, b: bb, pt, f };
    }
  }
  return null;
}
function energy(b) { const v = b.v.length(); return 0.5 * b.rf.g / 1000 * v * v; }
function hitRing(b, T, a, bb, pt) {
  const r = Math.hypot(a, bb);
  const score = r <= T.R ? Math.max(1, 10 - Math.floor(r / T.R * 10)) : 0;
  T.hits.push({ a, b: bb, score }); T.score += score;
  paintRing(T);
  spawnPuff(pt.clone().addScaledVector(T.n, -0.1), 0xe8e2d0, 0.25 + T.D * 0.0004, 0.8, 2, 0.2, 0.05);
  const dist = pt.distanceTo(camera.position);
  sndImpact('paper', dist / 343, dist);
  if (!b.reported) { b.reported = true; STATS.hits++; STATS.points += score; report({ kind: 'ring', T, a, b: bb, score, t: b.t, v: b.v.length(), E: energy(b) }); }
}
function hitSteel(b, T, a, ly, pt) {
  T.hits.push({ a, b: ly }); T.score += 5;
  T.swingV += clamp(b.rf.g * b.v.length() / 9000, 0.3, 4) * (0.6 + Math.random() * 0.4);
  paintSteel(T);
  spawnSpark(pt, 0.35 + T.D * 0.0012);
  spawnPuff(pt, 0xc9c6bb, 0.4 + T.D * 0.0006, 0.6, 3, 0.4, 0.08);
  const dist = pt.distanceTo(camera.position);
  sndImpact('steel', dist / 343, dist);
  b.alive = false; b.cur.copy(pt);
  if (!b.reported) { b.reported = true; STATS.hits++; STATS.points += 5; report({ kind: 'steel', T, a, b: ly - 0.735, t: b.t, v: b.v.length(), E: energy(b) }); }
  if (BCAM.b === b) BCAM.hold = 0.9;
}
function killBullet(b, pt, quiet) {
  b.alive = false;
  if (pt) {
    b.cur.copy(pt);
    const dist = pt.distanceTo(camera.position);
    if (!quiet) {
      const sz = 0.7 + clamp(dist / 1000, 0, 1.6) + Math.min(b.rf.g, 50) * 0.012;
      spawnPuff(pt, 0x9b8a68, sz, 1.8, b.player ? 6 : 2, 0.6, 0.25);
      if (b.player || dist < 120) sndImpact('ground', dist / 343, dist);
    }
  }
  if (!b.reported) {
    b.reported = true;
    if (HOOK.battle) { /* в бою разбор выстрела не показываем */ }
    else if (b.aim && b.aimPass) report({ kind: 'miss', T: b.aim, a: b.aimPass.a, b: b.aimPass.b, t: b.aimPass.t, v: b.aimPass.v });
    else if (b.aim && pt) {
      const short = b.aim.c.distanceTo(b.origin) - pt.distanceTo(b.origin);
      report({ kind: 'short', T: b.aim, short });
    } else report({ kind: 'none' });
  }
  if (BCAM.b === b) BCAM.hold = 0.9;
}

/* ---------------- сообщение о попадании ---------------- */
let toastT = 0;
function report(r) {
  updateStats();
  if (S.mode !== 'train') return;
  const sc = curScope(), u = UNIT[sc.unit], un = UNAME[sc.unit];
  let h = '', body = '';
  const offs = (a, bb, D) => {
    const v = Math.round(bb * 100), hz = Math.round(a * 100);
    const s1 = (v >= 0 ? 'выше ' : 'ниже ') + Math.abs(v) + ' см', s2 = (hz >= 0 ? 'правее ' : 'левее ') + Math.abs(hz) + ' см';
    const ce = -bb / D / u, cw = -a / D / u;
    return s1 + ', ' + s2 + '<br>поправка: ' + (ce >= 0 ? '▲' : '▼') + Math.abs(ce).toFixed(sc.unit === 'moa' ? 1 : 2) + ' ' + (cw >= 0 ? '▶' : '◀') + Math.abs(cw).toFixed(sc.unit === 'moa' ? 1 : 2) + ' ' + un;
  };
  if (r.kind === 'ring') {
    h = '<div class="h hit">Попадание · ' + r.T.D + ' м · ' + (r.score ? r.score + ' очк.' : 'в щит') + '</div>';
    body = offs(r.a, r.b, r.T.D) + '<br>' + r.t.toFixed(2) + ' с · ' + Math.round(r.v) + ' м/с · ' + Math.round(r.E) + ' Дж';
  } else if (r.kind === 'steel') {
    h = '<div class="h steel">Дзынь! Гонг ' + r.T.D + ' м</div>';
    body = offs(r.a, r.b, r.T.D) + '<br>' + r.t.toFixed(2) + ' с · ' + Math.round(r.v) + ' м/с · ' + Math.round(r.E) + ' Дж';
  } else if (r.kind === 'miss') {
    h = '<div class="h miss">Промах · цель ' + r.T.D + ' м</div>';
    body = offs(r.a, r.b, r.T.D) + '<br>' + r.t.toFixed(2) + ' с · ' + Math.round(r.v) + ' м/с';
  } else if (r.kind === 'short') {
    h = '<div class="h miss">Недолёт · цель ' + r.T.D + ' м</div>';
    body = 'пуля упала примерно в ' + Math.max(1, Math.round(r.short)) + ' м до цели — добавьте вертикальную поправку';
  } else {
    h = '<div class="h miss">Мимо</div>'; body = 'цель не определена — наведитесь на мишень';
  }
  const el = $('toast'); el.innerHTML = h + body; el.classList.add('show'); toastT = 6;
}
function updateStats() {
  $('stats').innerHTML = 'выстр <b>' + STATS.shots + '</b> · попад <b>' + STATS.hits + '</b> · очки <b>' + STATS.points + '</b>';
}

/* ---------------- дальномер ---------------- */
const LRF = { d: null, t: 0, ang: 0, T: null, pt: null };
const ray = new THREE.Raycaster();
function marchTerrain(o, dir, maxD) {
  let s = 1, prev = 0;
  while (s < maxD) {
    const x = o.x + dir.x * s, y = o.y + dir.y * s, z = o.z + dir.z * s;
    if (y < terrainH(x, z)) {
      let lo = prev, hi = s;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (o.y + dir.y * m < terrainH(o.x + dir.x * m, o.z + dir.z * m)) hi = m; else lo = m; }
      return hi;
    }
    prev = s; s += Math.max(0.5, s * 0.01);
  }
  return Infinity;
}
function rangeAt() {
  const o = camera.position, dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = HOOK.rayUnits ? HOOK.rayUnits(o, dir, 2500) : Infinity;
  best = Math.min(best, marchTerrain(o, dir, Math.min(best, 2500)));
  return best < 2500 ? best : null;
}
function laser() {
  const o = camera.position.clone(), dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = Infinity, bestT = null;
  ray.set(o, dir); ray.far = 4000;
  const hits = HOOK.battle ? [] : ray.intersectObjects(targetMeshes, false);
  if (hits.length) { best = hits[0].distance; bestT = hits[0].object.userData.T; }
  if (HOOK.rayUnits) { const u = HOOK.rayUnits(o, dir, Math.min(best, 4000)); if (u < best) { best = u; bestT = null; } }
  const tr = marchTerrain(o, dir, Math.min(best, 4000));
  if (tr < best) { best = tr; bestT = null; }
  LRF.d = best < 4000 ? best : null; LRF.t = 6; LRF.pt = LRF.d ? o.clone().addScaledVector(dir, LRF.d) : null; LRF.ang = Math.asin(clamp(dir.y, -1, 1)) / DEG; LRF.T = bestT;
  sndBeep();
}

/* ---------------- управление ---------------- */
const touch = $('touch');
const joyEl = $('joy'), knob = $('knob');
const JOY = { id: null, ox: 0, oy: 0 };
const LOOK = { id: null, x: 0, y: 0 };
const MDRAG = { id: null, x: 0, y: 0 };
// гироскоп: поворот телефона = поворот взгляда (как в PUBG Mobile)
const GYRO = { yaw: 0, pitch: 0, seen: false };
window.addEventListener('devicemotion', (e) => {
  const r = e.rotationRate; if (!r || r.beta == null || S.gyro === 'off') return;
  GYRO.seen = true;
  let it = e.interval || 16; if (it < 1) it *= 1000;
  const dt = Math.min(0.1, it / 1000);
  const ang = (screen.orientation && screen.orientation.angle != null) ? screen.orientation.angle : (window.orientation || 90);
  const sg = (ang === 270 || ang === -90) ? -1 : 1, inv = S.gyroInv ? -1 : 1;
  GYRO.yaw += r.beta * sg * dt * inv; GYRO.pitch += -r.gamma * sg * dt * inv;
});
function applyGyro() {
  const on = S.gyro === 'always' || (S.gyro === 'scope' && AIM.mode !== 'hip');
  if (on && !HOOK.dead) {
    const k = DEG * (S.gyroS || 1) * (0.35 + 0.65 * camera.fov / 65);
    P.yaw += GYRO.yaw * k; P.pitch = clamp(P.pitch + GYRO.pitch * k, -1.4, 1.4);
  }
  GYRO.yaw = 0; GYRO.pitch = 0;
}
// свободный обзор (как в Arma): голова поворачивается, оружие смотрит туда же, куда смотрело
const FL = { on: false, y: 0, p: 0 };
function freeLook(on) { if (on && (AIM.mode !== 'hip' || HOOK.dead)) return; FL.on = on; const b = $('bLook'); if (b) b.classList.toggle('on', on); }
function lookDelta(dx, dy, kind) {
  const k = (kind === 'mouse' ? 0.0022 : 0.0046) * S.sens * (camera.fov / 65) * (AIM.mode === 'hip' ? 1 : 0.85 * (S.sensS || 1)) * (HOOK.lookScale ? HOOK.lookScale() : 1);
  if (FL.on) { FL.y = clamp(FL.y - dx * k, -1.75, 1.75); FL.p = clamp(FL.p - dy * k, -0.9, 0.9); return; }
  P.yaw -= dx * k; P.pitch = clamp(P.pitch - dy * k, -1.4, 1.4);
}
function joyStart(e) {
  JOY.id = e.pointerId; JOY.ox = e.clientX; JOY.oy = e.clientY;
  const js = joyEl.offsetWidth || 96, r = js / 2;
  const cx = clamp(e.clientX, r + 4, innerWidth * 0.46 - r), cy = clamp(e.clientY, innerHeight * 0.58 + r * 0.6, innerHeight - r - 4);
  JOY.ox = cx; JOY.oy = cy;
  joyEl.style.left = (cx - r) + 'px'; joyEl.style.top = (cy - r) + 'px'; joyEl.style.bottom = 'auto';
}
function joyMove(e) {
  let dx = e.clientX - JOY.ox, dy = e.clientY - JOY.oy; const l = Math.hypot(dx, dy), m = (joyEl.offsetWidth || 130) * 0.4;
  if (l > m) { dx *= m / l; dy *= m / l; }
  knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  input.mx = dx / m; input.my = -dy / m;
}
function joyEnd() { JOY.id = null; input.mx = 0; input.my = 0; knob.style.transform = ''; if (window.HUD) window.HUD.apply(); else { joyEl.style.left = ''; joyEl.style.top = ''; joyEl.style.bottom = ''; } }

touch.addEventListener('pointerdown', (e) => {
  audioInit();
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement === touch) { if (e.button === 0) { fireHeld = true; fire(); } else if (e.button === 2) setAim('scope'); return; }
    try { const r = touch.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* нет захвата курсора */ }
    MDRAG.id = e.pointerId; MDRAG.x = e.clientX; MDRAG.y = e.clientY;
    return;
  }
  if (JOY.id === null && !document.body.classList.contains('drive') && e.clientX < innerWidth * 0.46 && e.clientY > innerHeight * 0.58) { joyStart(e); joyMove(e); }
  else if (LOOK.id === null) { LOOK.id = e.pointerId; LOOK.x = e.clientX; LOOK.y = e.clientY; }
  try { touch.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
touch.addEventListener('pointermove', (e) => {
  if (e.pointerId === JOY.id) joyMove(e);
  else if (e.pointerId === LOOK.id) { lookDelta(e.clientX - LOOK.x, e.clientY - LOOK.y, 'touch'); LOOK.x = e.clientX; LOOK.y = e.clientY; }
  else if (e.pointerId === MDRAG.id && document.pointerLockElement !== touch) { lookDelta(e.clientX - MDRAG.x, e.clientY - MDRAG.y, 'mouse'); MDRAG.x = e.clientX; MDRAG.y = e.clientY; }
});
const endPtr = (e) => { if (e.pointerId === JOY.id) joyEnd(); if (e.pointerId === LOOK.id) LOOK.id = null; if (e.pointerId === MDRAG.id) MDRAG.id = null; };
touch.addEventListener('pointerup', endPtr); touch.addEventListener('pointercancel', endPtr);
document.addEventListener('mousemove', (e) => { if (document.pointerLockElement === touch) lookDelta(e.movementX, e.movementY, 'mouse'); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('mouseup', (e) => { if (e.button === 0) fireHeld = false; });
touch.addEventListener('wheel', (e) => { if (AIM.mode !== 'hip') { setZoomFrac(zoomFrac() - Math.sign(e.deltaY) * 0.06); } e.preventDefault(); }, { passive: false });

// кнопка огня: нажатие — выстрел, далее палец можно тянуть для доводки (как в мобильных шутерах)
function fireButton(el) {
  let id = null, x = 0, y = 0;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); id = e.pointerId; x = e.clientX; y = e.clientY; try { el.setPointerCapture(id); } catch (err) { /* ignore */ } fireHeld = true; fire(); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; lookDelta(e.clientX - x, e.clientY - y, e.pointerType === 'mouse' ? 'mouse' : 'touch'); x = e.clientX; y = e.clientY; });
  const up = (e) => { if (e.pointerId === id) { id = null; fireHeld = false; } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
fireButton($('bFire')); fireButton($('bFireL'));
function tapButton(el, fn) { el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audioInit(); fn(); }); }
tapButton($('bScope'), () => setAim('scope'));
tapButton($('bScopeL'), () => setAim('scope'));
tapButton($('bBino'), () => setAim('bino'));
tapButton($('bCrouch'), () => setStance(1));
tapButton($('bProne'), () => setStance(2));
tapButton($('bReload'), reload);
tapButton($('bJump'), jump);
tapButton($('bLaser'), toggleLaser);
tapButton($('bRepair'), () => { if (HOOK.repair) HOOK.repair(); });
tapButton($('bLeanL'), () => setLean(-1));
tapButton($('bLeanR'), () => setLean(1));
// граната: нужно удержать кнопку ~0,3 с — случайно не бросишь; бросок — с анимацией (чека, замах)
function throwG() { if (HOOK.grenade && (!HOOK.grenReady || HOOK.grenReady())) startAction('throw', 0.85, HOOK.grenade, 0.5); }
(function () {
  const el = $('bGren'); let tm = null;
  const cancel = () => { if (tm) { clearTimeout(tm); tm = null; } el.classList.remove('on'); };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audioInit(); cancel(); el.classList.add('on'); tm = setTimeout(() => { tm = null; el.classList.remove('on'); throwG(); }, 320); });
  el.addEventListener('pointerup', () => { const was = !!tm; cancel(); if (was) throwG(); });   // короткое нажатие — тоже бросок
  ['pointercancel', 'pointerleave'].forEach((ev) => el.addEventListener(ev, cancel));
})();
// у наводчика техники — тепловизионный прицел (ТПВ): только «выкл / тепло»
const visNext = () => (HOOK.vehSeatNow && HOOK.vehSeatNow() === 'gun' ? (VIS.mode === 'thermal' ? 'off' : 'thermal') : VIS.mode === 'off' ? 'nvg' : VIS.mode === 'nvg' ? 'thermal' : 'off');
tapButton($('bVision'), () => setVision(visNext()));
tapButton($('bSquad'), () => { if (HOOK.squadMenu) HOOK.squadMenu(); });
tapButton($('bMed'), () => { if (HOOK.medkit) HOOK.medkit(); });
optWheelInit();
tapButton($('bMode'), toggleFireMode);
tapButton($('bBuild'), () => { if (HOOK.build) HOOK.build(); });
tapButton($('bSeat'), () => { if (HOOK.vehSeat) HOOK.vehSeat(); });
tapButton($('bVSmoke'), () => { if (HOOK.vehSmokeBtn) HOOK.vehSmokeBtn(); });
tapButton($('bAtgm'), () => { if (HOOK.vehAtgmBtn) HOOK.vehAtgmBtn(); });
tapButton($('bMine'), () => { if (HOOK.mineBtn) HOOK.mineBtn(); });
tapButton($('bDig'), () => { if (HOOK.dig) HOOK.dig(); });
tapButton($('bAmmo'), () => { if (HOOK.ammoReq) HOOK.ammoReq(); });
for (const [id, v] of [['bDrUp', 1], ['bDrDn', -1]]) { const e = $(id); if (!e) continue;   // дрон: держать — набор/снижение
  const on = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (HOOK.droneVZ) HOOK.droneVZ(v); }, off = (ev) => { if (ev) ev.preventDefault(); if (HOOK.droneVZ) HOOK.droneVZ(0); };
  e.addEventListener('pointerdown', on); e.addEventListener('pointerup', off); e.addEventListener('pointercancel', off); e.addEventListener('pointerleave', off); }
tapButton($('bDrone'), () => { if (HOOK.droneBtn) HOOK.droneBtn('rec'); });
tapButton($('bFpv'), () => { if (HOOK.droneBtn) HOOK.droneBtn('fpv'); });
tapButton($('bFpvH'), () => { if (HOOK.droneBtn) HOOK.droneBtn('fpvh'); });
tapButton($('bHGun'), () => { if (HOOK.heliGunBtn) HOOK.heliGunBtn(); });
tapButton($('bTroops'), () => { if (HOOK.vehTroops) HOOK.vehTroops(); });
tapButton($('bView'), () => { if (HOOK.viewBtn) HOOK.viewBtn(); });
tapButton($('bTow'), () => { if (HOOK.towBtn) HOOK.towBtn(); });
tapButton($('bFob'), () => { if (HOOK.buildFob) HOOK.buildFob(); });
(function () { const el = $('bLook'); if (!el) return; el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); freeLook(true); });
  ['pointerup', 'pointercancel'].forEach((ev) => el.addEventListener(ev, () => freeLook(false))); })();
tapButton($('bUse'), () => { if (HOOK.use) HOOK.use(); });
tapButton($('weapon'), toggleWeaponList);
// педали и руль за рулём: удержание — газ/тормоз, стрелки — руль
const PAD = { gas: 0, brake: 0, l: 0, r: 0, cruise: false };
function padCruise(on) { PAD.cruise = !!on; const g = $('vGas'); if (g) { g.classList.toggle('cruise', PAD.cruise); g.classList.toggle('on', PAD.cruise); } if (!on) PAD.gas = 0; else PAD.gas = 1; if (on && HOOK.toast) HOOK.toast('Круиз: газ зафиксирован. ТОРМОЗ — снять'); }
PAD.reset = () => { PAD.gas = PAD.brake = PAD.l = PAD.r = 0; padCruise(false); ['vGas', 'vBrake', 'vLeft', 'vRight'].forEach((id) => { const e = $(id); if (e) e.classList.remove('on'); }); };
[['vGas', 'gas'], ['vBrake', 'brake'], ['vLeft', 'l'], ['vRight', 'r']].forEach(([id, k]) => {
  const el = $(id); if (!el) return; let pid = null;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); audioInit(); pid = e.pointerId; PAD[k] = 1; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    // круиз: двойное нажатие на ГАЗ держит газ; ТОРМОЗ снимает
    if (k === 'gas') { const now = performance.now(); if (now - (PAD.gasT || 0) < 450) padCruise(!PAD.cruise); PAD.gasT = now; }
    if (k === 'brake' && PAD.cruise) padCruise(false);
  });
  const up = (e) => { if (e.pointerId !== pid) return; pid = null; if (!(k === 'gas' && PAD.cruise)) { PAD[k] = 0; el.classList.remove('on'); } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
});
// круговое меню «Ещё»: функции по кругу; нажать и отпустить на пункте — одним движением, или открыть и выбрать
const WHEEL = { pid: null, x: 0, y: 0, hot: null };
(function () { const x = document.createElement('div'); x.id = 'wheelX'; x.innerHTML = '<b>✕</b>ЗАКРЫТЬ'; $('morePanel').appendChild(x); x.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); $('morePanel').hidden = true; }); })();
function wheelOpen() {
  const P = $('morePanel'); P.hidden = false;
  const items = [...P.querySelectorAll('.rb')].filter((b) => !b.hidden && getComputedStyle(b).display !== 'none');
  const W = innerWidth, H = innerHeight, n = Math.max(1, items.length), sz = 54;
  const R = clamp(n * 12.5, 86, Math.min(132, H / 2 - sz / 2 - 6)), half = R + sz / 2 + 8;
  const cx = clamp(W * 0.6, half, W - half), cy = clamp(H * 0.5, half, H - half);
  P.style.left = (cx - half) + 'px'; P.style.top = (cy - half) + 'px'; P.style.width = P.style.height = (2 * half) + 'px';
  items.forEach((b, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; b.style.left = (half + Math.cos(a) * R) + 'px'; b.style.top = (half + Math.sin(a) * R) + 'px'; b.classList.remove('hot'); });
}
function wheelAt(x, y) { const el = document.elementFromPoint(x, y); return el && el.closest ? el.closest('#morePanel .rb') : null; }
$('bMore').addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('editing')) return;
  e.preventDefault(); e.stopPropagation(); audioInit();
  if (!$('morePanel').hidden) { $('morePanel').hidden = true; return; }
  wheelOpen(); WHEEL.pid = e.pointerId; WHEEL.x = e.clientX; WHEEL.y = e.clientY; WHEEL.hot = null;
});
document.addEventListener('pointermove', (e) => {
  if (WHEEL.pid !== e.pointerId || $('morePanel').hidden) return;
  const h = Math.hypot(e.clientX - WHEEL.x, e.clientY - WHEEL.y) > 24 ? wheelAt(e.clientX, e.clientY) : null;
  if (h !== WHEEL.hot) { if (WHEEL.hot) WHEEL.hot.classList.remove('hot'); WHEEL.hot = h; if (h) h.classList.add('hot'); }
});
document.addEventListener('pointerup', (e) => {
  if (WHEEL.pid !== e.pointerId) return;
  WHEEL.pid = null; const h = WHEEL.hot; WHEEL.hot = null;
  if (h) { h.classList.remove('hot'); h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: e.pointerId })); $('morePanel').hidden = true; }
});
$('morePanel').addEventListener('pointerup', (e) => { if (e.target.closest('.rb')) setTimeout(() => { $('morePanel').hidden = true; }, 160); });
const bBreath = $('bBreath');
bBreath.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); BR.hold = true; bBreath.classList.add('on'); try { bBreath.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
const brUp = () => { BR.hold = false; bBreath.classList.remove('on'); };
bBreath.addEventListener('pointerup', brUp); bBreath.addEventListener('pointercancel', brUp);
// барабанчики с автоповтором
document.querySelectorAll('#tur .tb').forEach((b) => {
  let rep = null, del = null;
  const stop = () => { clearTimeout(del); clearInterval(rep); rep = del = null; };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); audioInit(); const t = b.dataset.t; turretStep(t); if (t !== '0') del = setTimeout(() => { rep = setInterval(() => turretStep(t), 70); }, 380); });
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('pointerleave', stop);
});
// ползунок кратности
(function () {
  const z = $('zoom'); let id = null;
  const setFromY = (y) => { const r = z.getBoundingClientRect(); setZoomFrac(1 - (y - r.top - 12) / (r.height - 24)); };
  z.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); id = e.pointerId; try { z.setPointerCapture(id); } catch (err) { /* ignore */ } setFromY(e.clientY); });
  z.addEventListener('pointermove', (e) => { if (e.pointerId === id) setFromY(e.clientY); });
  z.addEventListener('pointerup', () => { id = null; }); z.addEventListener('pointercancel', () => { id = null; });
})();
$('bMenu').addEventListener('click', openMenu);
$('bCard').addEventListener('click', openCard);
$('cardClose').addEventListener('click', () => { $('card').hidden = true; });

window.addEventListener('keydown', (e) => {
  if (!$('menu').hidden) { if (e.code === 'Enter') startGame(); return; }
  const k = e.code; input.keys[k] = true;
  // в полёте дрона клавиши управляют дроном: пробел/C — высота, Enter — «ОГОНЬ»; боец в это время не стреляет и не прыгает
  if (HOOK.droneOn && HOOK.droneOn()) {
    if (k === 'Space' || k === 'Tab' || /^Arrow/.test(k)) e.preventDefault();
    if (k === 'Enter' && !e.repeat) { e.preventDefault(); fire(); } else if (k === 'KeyN') setVision(visNext()); else if (k === 'KeyM' || k === 'Escape') openMenu();
    return;
  }
  // вертолёт: пробел/C — высота, Enter — «ОГОНЬ», остальные клавиши работают как обычно
  if (HOOK.heliOn && HOOK.heliOn()) {
    if (k === 'Space' || k === 'KeyC') { e.preventDefault(); return; }
    if (k === 'Enter') { e.preventDefault(); if (!e.repeat) { fireHeld = true; fire(); } return; }
    if (k === 'KeyT' && e.repeat) return;
    if (k === 'KeyB' && HOOK.vehSeatNow && HOOK.vehSeatNow() === 'drive') { if (!e.repeat && HOOK.heliGunBtn) HOOK.heliGunBtn(); return; }
    if (k === 'KeyV') { if (!e.repeat && HOOK.viewBtn) HOOK.viewBtn(); return; }
  }
  if (k === 'Space') { e.preventDefault(); if (!e.repeat) { fireHeld = true; fire(); } }
  else if (k === 'KeyQ') setAim('scope');
  else if (k === 'KeyE') jump();
  else if (k === 'KeyO') setLean(-1);
  else if (k === 'KeyP') setLean(1);
  else if (k === 'KeyK') { if (!(HOOK.vehSmokeBtn && HOOK.vehSmokeBtn())) throwG(); }
  else if (k === 'Comma') cycleOptic();
  else if (k === 'KeyB') toggleFireMode();
  else if (k === 'KeyJ') { if (HOOK.build) HOOK.build(); }
  else if (k === 'KeyI') { if (HOOK.vehSeat) HOOK.vehSeat(); }
  else if (k === 'AltLeft') freeLook(true);
  else if (k === 'KeyN') setVision(visNext());
  else if (k === 'KeyH' && HOOK.medkit) HOOK.medkit();
  else if (k === 'KeyT' && HOOK.vehAtgmBtn && HOOK.vehAtgmBtn()) { /* ПТУР */ }
  else if (k === 'KeyT' && HOOK.squadMenu) HOOK.squadMenu();
  else if (k === 'KeyU' && HOOK.use) HOOK.use();
  else if (k === 'Period') setAim('bino');
  else if (k === 'KeyC') { if (!(HOOK.vehTroops && HOOK.vehTroops())) setStance(1); }
  else if (k === 'KeyZ') setStance(2);
  else if (k === 'KeyR') reload();
  else if (k === 'KeyF') { audioInit(); laser(); }
  else if (k === 'ShiftLeft' || k === 'ShiftRight') BR.hold = true;
  else if (k === 'ArrowUp') { e.preventDefault(); turretStep('e+'); }
  else if (k === 'ArrowDown') { e.preventDefault(); turretStep('e-'); }
  else if (k === 'ArrowLeft') { e.preventDefault(); turretStep('w-'); }
  else if (k === 'ArrowRight') { e.preventDefault(); turretStep('w+'); }
  else if (k === 'KeyX') turretStep('0');
  else if (k === 'Tab') { e.preventDefault(); if ($('card').hidden) openCard(); else $('card').hidden = true; }
  else if (k === 'KeyM' || k === 'Escape') openMenu();
  else if (/^Digit[0-9]$/.test(k)) { if (HOOK.canSwitch && !HOOK.canSwitch()) return; if (HOOK.battle) { const l = weaponChoices(), i = l[(+k.slice(5) + 9) % 10]; if (i != null) selectRifle(i); } else { const i = (+k.slice(5) + 9) % 10; if (!RIFLES[i].mounted) selectRifle(i); } }
  else if (k === 'KeyG' && HOOK.callArt) HOOK.callArt();
  else if (k === 'KeyL') toggleLaser();
  else if (k === 'KeyV' && HOOK.point) HOOK.point();
  else if (k === 'KeyY' && HOOK.designate) HOOK.designate();
});
window.addEventListener('keyup', (e) => { input.keys[e.code] = false; if (e.code === 'AltLeft') freeLook(false); if (e.code === 'Space' || e.code === 'Enter') fireHeld = false; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') BR.hold = false; });

/* ---------------- обновление игрока, качание, отдача ---------------- */
function updatePlayer(dt) {
  let mx = input.mx, my = input.my;
  const K = input.keys;
  if (K.KeyW) my += 1; if (K.KeyS) my -= 1; if (K.KeyA) mx -= 1; if (K.KeyD) mx += 1;
  const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
  const st = stOf();
  if (HOOK.dead) { mx = 0; my = 0; }
  if (HOOK.vehInput && HOOK.vehInput(mx, my, dt, K)) { P.moving = lerp(P.moving, 0, Math.min(1, dt * 6)); P.sprint = P.gunRun = false; P.slide = null; P.fireQ = 0; if (P.vault) { P.vault = null; P.jy = 0; } return; }   // за рулём: джойстик — газ и руль
  const wantRun = (K.ShiftLeft || K.ShiftRight || P.runLock || (IS_TOUCH && input.my > 0.95)) && my > 0.5 && AIM.mode === 'hip' && P.stance === 0 && !((HOOK.limp || 0) >= 2);   // тяжело ранена нога — не бежать
  // «бег с огнём»: пока жмёте «ОГОНЬ» (и чуть после) — оружие у плеча, скорость между шагом и бегом
  P.gunT = Math.max(0, (P.gunT || 0) - dt); if (fireHeld && P.gunT > 0) P.gunT = Math.max(P.gunT, 0.5);
  const run0 = wantRun && Math.hypot(mx, my) > 0.3; P.gunRun = run0 && P.gunT > 0 && !P.vault; P.sprint = run0 && !P.gunRun;
  const sl = slideTick(dt, mx); if (sl) { mx = sl.mx; my = sl.my; P.sprint = false; P.gunRun = false; }
  const sp = (sl ? sl.sp : P.sprint ? (P.robot ? 9.5 : 7.4) : P.gunRun ? (P.robot ? 7.4 : 5.5) : st.speed * (AIM.mode === 'hip' ? 1 : curRifle().type === 'sniper' ? 0.45 : 0.62)) * (HOOK.speedMul || 1) * (1 - 0.17 * (HOOK.limp || 0));
  const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), vlt = vaultTick(dt, P.sprint);
  if (vlt) P.sprint = true;   // оружие опущено, пока руки заняты
  else {
    const x0 = P.x, z0 = P.z;
    P.x += (mx * cy - my * sy) * sp * dt;
    P.z += (-mx * sy - my * cy) * sp * dt;
    if (PITS.length && !(HOOK.chute)) pitWalk(x0, z0, dt, Math.hypot(mx, my), mx, my);
  }
  if (HOOK.battle) { P.x = clamp(P.x, -700, 700); P.z = clamp(P.z, -2300, 560); } else { P.x = clamp(P.x, -160, 160); P.z = clamp(P.z, -320, 90); }
  if (vlt) { /* высоту ведёт перелезание */ }
  else if (HOOK.chute) { P.vy = -5.5; P.jy = Math.max(0, P.jy - 5.5 * dt); if (P.jy <= 0) { landDip = 0.22; P.vy = 0; if (HOOK.land) HOOK.land(); } }
  else if (P.jy > 0 || P.vy > 0) { P.vy -= (P.vy > 0 ? 24 : 38) * dt; P.jy += P.vy * dt; if (P.jy <= 0) { landDip = clamp(-P.vy * 0.022, 0.05, 0.24); SHAKE.a += 0.012; P.jy = 0; P.vy = 0; if (HOOK.land) HOOK.land(); } }
  if (HOOK.move && !P.vault) HOOK.move();
  P.moving = lerp(P.moving, Math.min(1, Math.hypot(mx, my)), dt * 6);
  P.eye = lerp(P.eye, st.eye, Math.min(1, dt * (st.eye < P.eye ? 16 : 9)));
  const pb = P.bob; P.bob += dt * Math.PI * (sp > 0.1 ? 1.05 + 0.235 * sp : 0) * P.moving;   // частота шага как у человека: шаг ~1,9, бег ~2,8 в секунду
  if (AC && S.sound && P.moving > 0.3 && P.jy <= 0 && Math.floor(pb / Math.PI) !== Math.floor(P.bob / Math.PI)) {
    const t = AC.currentTime, k = P.slide ? 0 : P.sprint ? 1.4 : P.gunRun ? 1.25 : P.stance ? 0.5 : 1;
    if (P.robot) { noiseHit(t, 0.09, 'lowpass', 260, 0.35 * k); tone(t + 0.01, 1900 + Math.random() * 400, 0.05, 0.05 * k, 'triangle'); tone(t, 900, 0.06, 0.04 * k, 'square', 600); }
    else if (P.stance === 2) sfx('rustle', 0.35);
    else if (!P.slide) stepSnd(P.sprint || P.gunRun ? 1 : P.stance ? -1 : 0);
  }
}
// упор оружия (Squad/Arma): лёжа, на сошках, на укрытии/бруствере — меньше качание и отдача
const REST = { k: 1, kind: '', t: 0, bip: 0 }, BIPOD = ['rpk', 'pkm', 'sv98', 'm24', 't5000', 'awm', 'm107', 'ksvk'];
function restTerrain() { const d = 0.6, h = terrainH(P.x - Math.sin(P.yaw) * d, P.z - Math.cos(P.yaw) * d), ey = terrainH(P.x, P.z) + P.eye; return h > ey - 0.45 && h < ey - 0.08; }
function updateRest(dt) {
  const rf = curRifle(); REST.t -= dt;
  if (REST.t <= 0) {
    REST.t = 0.2; let kind = '';
    if (!HOOK.dead && !rf.mounted && rf.type !== 'rocket' && rf.type !== 'mortar' && P.moving < 0.25 && !P.sprint && P.jy <= 0 && !VM.act) {
      if (P.stance === 2) kind = BIPOD.indexOf(rf.id) >= 0 ? 'bipod' : 'prone';
      else if (HOOK.restAt ? HOOK.restAt() : restTerrain()) kind = BIPOD.indexOf(rf.id) >= 0 ? 'bipod' : 'rest';
    }
    if (kind !== REST.kind) { if (kind === 'bipod' || REST.kind === 'bipod') { sfx('boltBack', 0.3); sfx('click', 0.4, 0.12); } else if (kind) sfx('rustle', 0.25); REST.kind = kind; }
  }
  const tk = REST.kind === 'bipod' ? 0.22 : REST.kind === 'rest' ? 0.4 : REST.kind === 'prone' ? 0.7 : 1;
  REST.k += (tk - REST.k) * Math.min(1, dt * 6);
  REST.bip += ((REST.kind === 'bipod' ? 1 : 0) - REST.bip) * Math.min(1, dt * 5);
  // усталость: после бега руки ходят ходуном, слышно тяжёлое дыхание
  P.fat = clamp((P.fat || 0) + (P.sprint ? dt / 14 : P.gunRun ? dt / 20 : -dt / (P.stance === 2 ? 9 : 16)), 0, 1);
  if (P.fat > 0.35 && !HOOK.dead) { REST.br = (REST.br || 0) - dt; if (REST.br <= 0) { REST.br = 1.5 - P.fat * 0.75; sfx('breath', 0.18 + P.fat * 0.3); } }
}
function updateSway(dt) {
  updateRest(dt);
  const st = stOf();
  if (BR.hold && BR.stamina > 0 && BR.gasp <= 0) {
    BR.factor = lerp(BR.factor, 0.1, dt * 3);
    BR.stamina -= dt / 7;
    if (BR.stamina <= 0) { BR.stamina = 0; BR.gasp = 2.5; }
  } else {
    const target = BR.gasp > 0 ? 2.2 : (BR.stamina < 0.3 ? 1.4 : 1);
    BR.factor = lerp(BR.factor, target, dt * 2);
    if (!BR.hold || BR.gasp > 0) BR.stamina = Math.min(1, BR.stamina + dt / 9);
    BR.gasp = Math.max(0, BR.gasp - dt);
  }
  const rate = (BR.gasp > 0 ? 2.2 : 1) * (1 + P.moving * 0.8);
  BR.phase += dt * TAU / 4.2 * rate;
  const amp = st.sway * (1 + P.moving * 2.5) * BR.factor * (curRifle().mounted ? 0.15 : 1) * (1 + SUP.v * 0.9) * REST.k * (1 + (P.fat || 0) * 1.6) * (1 + 0.45 * (HOOK.armW || 0));
  const tr = st.tremor * (0.45 + 0.55 * BR.factor) * (1 + P.moving) * (0.45 + 0.55 * REST.k) * (1 + (P.fat || 0));
  const tt = simT;
  const heart = Math.pow(Math.max(0, Math.sin(tt * TAU * 1.25)), 12) * 0.25 * st.tremor;
  SW.x = amp * (Math.sin(BR.phase) * 0.8 + 0.3 * Math.sin(BR.phase * 2.7 + 1.3)) + tr * (vnoise(tt * 5, 1.1) - 0.5) * 2;
  SW.y = amp * Math.sin(BR.phase * 2) * 0.45 + tr * (vnoise(tt * 5, 7.7) - 0.5) * 2 + heart;
  // отдача: затухающая пружина
  REC.v += (-120 * REC.k - 19 * REC.v) * dt;
  REC.k += REC.v * dt;
  cycleT = Math.max(0, cycleT - dt);
  if (reloadT > 0) { reloadT -= dt; if (reloadT <= 0) { reloadT = 0; const st = curTur(); st.ammo = curRifle().mag; if (st.reserve != null) st.reserve = Math.max(0, st.reserve - 1); else if (st.mags != null) st.mags = Math.max(0, st.mags - 1); updateWeaponUI(); } }
}
/* ---------------- анимации оружия в руках ---------------- */
const VM = { spr: 0, st0: 0, stT: 0, stD: 0, py: null, pp: 0, lx: 0, ly: 0, draw: 0, act: null, empty: false, evs: [], bc: 0 };
// ключи: [[u, [значения…]], …] — плавная интерполяция между соседними
function kf(keys, u) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (u <= keys[i][0]) { const a = keys[i - 1], b = keys[i], t0 = (u - a[0]) / Math.max(1e-6, b[0] - a[0]), t = t0 * t0 * (3 - 2 * t0); return a[1].map((v, j) => v + (b[1][j] - v) * t); }
  return keys[keys.length - 1][1];
}
const BOLT_K = [[0, [0, 0]], [0.2, [1, 0]], [0.42, [1, 1]], [0.62, [1, 0]], [0.85, [0, 0]], [1, [0, 0]]];
const _rp = { hand: new V3(), mag: new V3(), roll: 0, pitch: 0, dx: 0, dy: 0, magRot: 0, magVis: true, bolt: 0 };
function vmReloadPose(rf, U, u) {
  const R = _rp, G = U.magGrab || new V3(0, -0.1, 0.25), B = U.boltGrabL || G;
  R.mag.set(0, 0, 0); R.magRot = 0; R.magVis = true; R.bolt = 0;
  if (rf.type === 'rocket' && !rf.gl) {
    const fr = [G.x, G.y, G.z - 0.5];
    const h = kf([[0, [0, 0, 0]], [0.15, [-0.06, -0.38, 0.22]], [0.45, [-0.06, -0.38, 0.22]], [0.62, fr], [0.8, [G.x, G.y, G.z]], [0.88, [G.x, G.y, G.z]], [1, [0, 0, 0]]], u);
    R.hand.set(h[0], h[1], h[2]);
    if (u < 0.45) R.magVis = false; else if (u < 0.8) R.mag.set(h[0] - G.x, h[1] - G.y, h[2] - G.z);
    const w = kf([[0, [0, 0]], [0.15, [0.08, 0.05]], [0.5, [-0.12, 0.32]], [0.85, [-0.1, 0.28]], [1, [0, 0]]], u);
    R.roll = w[0]; R.pitch = w[1]; R.dx = 0; R.dy = -w[1] * 0.08; return R;
  }
  const E = VM.empty, out = [-0.06, -0.42, 0.22];
  const keys = [[0, [0, 0, 0]], [0.13, [G.x, G.y, G.z]], [0.22, [G.x, G.y - 0.09, G.z + 0.02]], [0.34, out], [0.5, out], [0.58, [G.x, G.y - 0.1, G.z + 0.03]], [0.66, [G.x, G.y, G.z]], [0.7, [G.x, G.y - 0.012, G.z]]];
  if (E) keys.push([0.78, [B.x, B.y, B.z]], [0.83, [B.x, B.y, B.z + 0.07]], [0.86, [B.x, B.y, B.z + 0.07]], [0.9, [B.x, B.y, B.z]], [1, [0, 0, 0]]);
  else keys.push([0.8, [G.x * 0.4, G.y * 0.4, G.z * 0.4]], [1, [0, 0, 0]]);
  const h = kf(keys, u); R.hand.set(h[0], h[1], h[2]);
  if (u >= 0.13 && u < 0.22) R.mag.set(h[0] - G.x, h[1] - G.y, h[2] - G.z);
  else if (u >= 0.22 && u < 0.5) { const f = (u - 0.22) / 0.12; R.mag.set(0, -0.09 - f * f * 0.35, 0.02 + f * 0.04); R.magRot = f * 0.8; R.magVis = f < 1; }
  else if (u >= 0.5 && u < 0.66) R.mag.set(h[0] - G.x, h[1] - G.y, h[2] - G.z);
  if (E && U.bolt && u >= 0.78 && u < 0.9) R.bolt = Math.max(0, h[2] - B.z);
  const w = kf(E ? [[0, [0, 0, 0]], [0.13, [-0.5, 0.1, 0.05]], [0.62, [-0.5, 0.12, 0.05]], [0.7, [-0.4, 0.08, 0.04]], [0.78, [-0.35, 0.1, 0.03]], [0.9, [-0.35, 0.1, 0.03]], [1, [0, 0, 0]]]
    : [[0, [0, 0, 0]], [0.13, [-0.5, 0.1, 0.05]], [0.62, [-0.5, 0.12, 0.05]], [0.7, [-0.4, 0.08, 0.04]], [1, [0, 0, 0]]], u);
  R.roll = w[0]; R.pitch = w[1]; R.dy = w[2]; R.dx = Math.abs(w[0]) * 0.04;
  return R;
}
function reloadEvents(rf, empty) {
  if (rf.type === 'rocket') return [{ u: 0.08, s: 'rustle' }, { u: 0.55, s: 'pouch' }, { u: 0.78, s: 'rocketIn', g: 0.8 }, { u: 0.9, s: 'click' }];
  const e = [{ u: 0.12, s: 'magOut' }, { u: empty ? 0.3 : 0.32, s: empty ? 'magDrop' : 'pouch', g: 0.5 }, { u: 0.46, s: 'pouch', g: 0.5 }, { u: 0.65, s: 'magIn', g: 0.9 }, { u: 0.7, s: 'click', g: 0.5 }];
  if (empty) e.push({ u: 0.82, s: 'boltBack' }, { u: 0.875, s: 'boltFwd', g: 0.9 });
  return e;
}
// действия: перевязка, бросок гранаты — оружие опущено, видны руки
let AH = null;
function actHandsBuild() {
  AH = new THREE.Group(); camera.add(AH); AH.visible = false;
  const hand = (sx) => { const q = new THREE.Group();
    const geo = mergeGeos([ellG(0, 0, 0, 0.036, 0.02, 0.05), ...[0, 1, 2, 3].map((i) => limbG(new V3(sx * (-0.022 + i * 0.015), 0.004, -0.04), new V3(sx * (-0.024 + i * 0.016), -0.012, -0.075), 0.008, 0.007, 6)), limbG(new V3(sx * 0.03, 0, -0.01), new V3(sx * 0.045, 0.01, -0.045), 0.009, 0.008, 6)]);
    const gm = new THREE.Mesh(geo, ARM.glove); q.add(gm);
    const sl = new THREE.Mesh(mergeGeos([limbG(new V3(0, -0.005, 0.045), new V3(sx * 0.03, -0.03, 0.12), 0.03, 0.033, 10)]), ARM.cuff); q.add(sl);
    const sv = new THREE.Mesh(mergeGeos([limbG(new V3(sx * 0.03, -0.03, 0.115), new V3(sx * 0.12, -0.2, 0.42), 0.041, 0.055, 12)]), ARM.sleeve); q.add(sv);
    q.children.forEach((m) => { m.renderOrder = 1; }); AH.add(q); return q; };
  AH.userData.L = hand(-1); AH.userData.R = hand(1);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 14), new THREE.MeshLambertMaterial({ color: 0xe9e5da })); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.0, -0.06); AH.userData.R.add(roll); AH.userData.roll = roll;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.16), new THREE.MeshLambertMaterial({ color: 0xefebe2, side: THREE.DoubleSide })); AH.add(strip); AH.userData.strip = strip;
  const gr = new THREE.Group(); const body = new THREE.Mesh(vmTag(new THREE.SphereGeometry(0.03, 14, 10), 0x4b5636), vmMat(0x4b5636)); body.scale.set(1, 1.15, 1); gr.add(body);
  const fz = new THREE.Mesh(vmTag(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 10), 0x8a8a80), vmMat(0x8a8a80)); fz.position.y = 0.04; gr.add(fz);
  const lv = new THREE.Mesh(vmTag(new THREE.BoxGeometry(0.008, 0.06, 0.012), 0x8a8a80), vmMat(0x8a8a80)); lv.position.set(0.026, 0.012, 0); lv.rotation.z = -0.15; gr.add(lv);
  gr.position.set(0, 0.01, -0.07); AH.userData.R.add(gr); AH.userData.gren = gr;
  AH.traverse((o) => { o.renderOrder = 2; });
}
function startAction(kind, dur, fn, at) {
  if (VM.act || HOOK.dead || reloadT > 0) return false;
  if (AIM.mode !== 'hip') setAim('hip');
  VM.act = { k: kind, t: 0, dur, fn, at: at == null ? 0.95 : at, fired: false };
  if (kind === 'bandage') sfx('rip', 0.7); else if (kind === 'throw') sfx('pin', 0.7); else if (kind === 'optic') sfx('rustle', 0.5);
  return true;
}
function vmActHands(dt, actK) {
  const a = VM.act;
  if (a && HOOK.dead) { VM.act = null; }
  if (!VM.act) { if (AH) AH.visible = false; return; }
  if (!AH) actHandsBuild();
  a.t += dt; const u = a.t / a.dur;
  if (!a.fired && u >= a.at) { a.fired = true; try { if (a.fn) a.fn(); } catch (e) { console.warn(e); } if (a.k === 'bandage') sfx('rip', 0.55); }
  if (u >= 1) { VM.act = null; AH.visible = false; return; }
  if (a.k === 'optic') { AH.visible = false; return; }
  if (a.k === 'dig') { AH.visible = false; a.ds = (a.ds || 0) - dt; if (a.ds <= 0) { a.ds = 0.75; sfx('dig', 0.6); SHAKE.a += 0.004; } return; }
  AH.visible = true; const L = AH.userData.L, R = AH.userData.R, up = (1 - actK) * 0.3, w = a.t * 8;
  if (a.k === 'bandage') {
    L.visible = true; AH.userData.roll.visible = true; AH.userData.gren.visible = false; AH.userData.strip.visible = true;
    L.position.set(-0.06 + Math.sin(w * 0.5) * 0.01, -0.15 - up, -0.32); L.rotation.set(0.2, 0.3, 0.9);
    R.position.set(-0.03 + Math.cos(w) * 0.055, -0.14 - up + Math.sin(w) * 0.045, -0.3); R.rotation.set(0.3, -0.2, -0.5 + Math.sin(w) * 0.3);
    AH.userData.roll.rotation.x = w * 2;
    const st = AH.userData.strip; st.position.set((L.position.x + R.position.x) / 2, (L.position.y + R.position.y) / 2, -0.31); st.lookAt(camera.position); st.rotation.z = Math.atan2(R.position.y - L.position.y, R.position.x - L.position.x) + Math.PI / 2;
  } else {
    AH.userData.roll.visible = false; AH.userData.strip.visible = false; AH.userData.gren.visible = u < 0.5;
    L.visible = u < 0.3; L.position.set(0.05, -0.22 - up + Math.sin(Math.min(1, u / 0.25) * Math.PI) * 0.04, -0.32); L.rotation.set(0.2, 0, -0.6);
    const p = kf([[0, [0.16, -0.3, -0.32]], [0.15, [0.12, -0.2, -0.3]], [0.42, [0.2, -0.04, -0.12]], [0.52, [0.06, 0.02, -0.55]], [0.75, [0.1, -0.35, -0.4]], [1, [0.1, -0.45, -0.4]]], u);
    R.position.set(p[0], p[1], p[2]); R.rotation.set(-0.4 + u, 0, -0.3);
    if (u > 0.45 && !a.wh) { a.wh = true; sfx('whoosh', 0.6); }
  }
}
/* ---------------- звуки механики: заранее синтезированные буферы ---------------- */
const SFXB = {};
function sfxFill(name, d, sr) {
  let s0 = name.length * 977 + 3; const R = () => { s0 = (s0 * 16807) % 2147483647; return s0 / 1073741823.5 - 1; };
  // удар стальной детали: несколько негармоничных мод + щелчок
  const clank = (t0, f, g, tau, nz) => { const i0 = Math.floor(t0 * sr); const ratios = [1, 1.59, 2.37, 3.62, 5.1], amps = [1, 0.6, 0.45, 0.3, 0.18];
    for (let i = i0; i < d.length && i < i0 + sr * tau * 6; i++) { const t = (i - i0) / sr; let v = (nz || 0.6) * R() * Math.exp(-t / 0.0025);
      for (let k = 0; k < 5; k++) v += amps[k] * Math.sin(2 * Math.PI * f * ratios[k] * t) * Math.exp(-t / (tau / (1 + k * 0.6)));
      d[i] += v * g; } };
  // шорох/скольжение: шум через простой фильтр, огибающая
  const scrape = (t0, dur, g, br) => { const i0 = Math.floor(t0 * sr), n = Math.floor(dur * sr); let l = 0; for (let i = 0; i < n && i0 + i < d.length; i++) { const t = i / n; l += (R() - l) * br; d[i0 + i] += (R() - l) * g * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.sin(t * 60)); } };
  const thump = (t0, f, g, tau) => { const i0 = Math.floor(t0 * sr); for (let i = i0; i < d.length && i < i0 + sr * tau * 6; i++) { const t = (i - i0) / sr; d[i] += Math.sin(2 * Math.PI * f * t * (1 - t * 2)) * Math.exp(-t / tau) * g; } };
  if (name === 'magOut') { clank(0, 2600, 0.5, 0.01); scrape(0.02, 0.09, 0.5, 0.5); clank(0.1, 1500, 0.35, 0.015); }
  else if (name === 'magIn') { scrape(0, 0.05, 0.4, 0.4); clank(0.05, 1100, 1, 0.03, 1); thump(0.05, 140, 0.8, 0.03); clank(0.075, 2200, 0.4, 0.012); }
  else if (name === 'magDrop') { thump(0.12, 90, 0.6, 0.05); scrape(0.12, 0.08, 0.35, 0.15); clank(0.13, 700, 0.25, 0.02); }
  else if (name === 'pouch') { scrape(0, 0.18, 0.6, 0.12); scrape(0.1, 0.12, 0.4, 0.3); }
  else if (name === 'boltBack') { scrape(0, 0.06, 0.5, 0.6); clank(0.055, 1700, 0.8, 0.02); }
  else if (name === 'boltFwd') { clank(0, 1250, 1, 0.035, 1); clank(0.012, 2900, 0.5, 0.012); thump(0, 180, 0.5, 0.02); }
  else if (name === 'click') { clank(0, 3300, 0.6, 0.006); }
  else if (name === 'rustle') { scrape(0, 0.32, 0.7, 0.08); scrape(0.12, 0.25, 0.4, 0.2); clank(0.15, 3100, 0.06, 0.02); }
  else if (name === 'rip') { for (let k = 0; k < 14; k++) scrape(k * 0.028 + R() * 0.01, 0.03, 0.9 * (1 - k / 16), 0.7); }
  else if (name === 'pin') { clank(0, 3400, 0.6, 0.04); clank(0.09, 2100, 0.4, 0.03); }
  else if (name === 'whoosh') { scrape(0, 0.25, 0.7, 0.05); }
  else if (name === 'rocketIn') { scrape(0, 0.12, 0.5, 0.25); thump(0.12, 160, 0.9, 0.04); clank(0.12, 900, 0.5, 0.03); }
  else if (name === 'breath') { let l = 0, l2 = 0; const n = d.length; for (let i = 0; i < n; i++) { const t = i / sr; l += (R() - l) * 0.35; l2 += (l - l2) * 0.35; const e = t < 0.55 ? Math.sin(Math.PI * t / 0.55) * 0.7 : t > 0.65 && t < 1.2 ? Math.sin(Math.PI * (t - 0.65) / 0.55) : 0; d[i] += (l - l2 * 0.8) * e * e; } }
  else if (name === 'dig') { thump(0, 75, 0.9, 0.04); scrape(0.01, 0.22, 0.8, 0.22); for (let k = 0; k < 18; k++) { const i0 = Math.floor((0.05 + Math.abs(R()) * 0.3) * sr); let p = 0; for (let j = 0; j < sr * 0.002 && i0 + j < d.length; j++) { const n = R(); d[i0 + j] += (n - p) * 0.3; p = n * 0.5; } } clank(0.0, 900, 0.12, 0.02); }
  else if (name === 'mech') { clank(0, 1900, 0.5, 0.012); clank(0.035, 1300, 0.6, 0.016); thump(0.035, 160, 0.3, 0.015); }
  else if (name.startsWith('shell')) { const v = +name.slice(5); clank(0, 4100 + v * 420, 0.5, 0.03); clank(0.08 + v * 0.02, 4600 - v * 200, 0.3, 0.02); clank(0.15 + v * 0.03, 3900, 0.15, 0.015); }
  else if (name.startsWith('step')) {
    // шаг по земле/траве: глухой удар пятки (сильно отфильтрованный шум) + хруст перекатом на носок + шелест травы
    const v = +name.slice(4), i0 = 0; let l1 = 0, l2 = 0;
    const heel = 0.022 + (v % 3) * 0.004, roll = 0.055 + (v % 2) * 0.02;
    for (let i = 0; i < d.length; i++) { const t = i / sr; let o = 0;
      // пятка: шум через два однополюсных ФНЧ (~250 Гц)
      l1 += (R() - l1) * 0.06; l2 += (l1 - l2) * 0.06; if (t < 0.09) o += l2 * 7 * Math.exp(-t / heel) * Math.min(1, t / 0.003);
      // шелест травы: высокочастотный шум, мягкая огибающая
      if (t < 0.2) { const e = Math.sin(Math.PI * Math.min(1, t / 0.2)); o += (R() - l1) * 0.05 * e * (v % 2 ? 1 : 0.6); }
      d[i] += o; }
    // хруст: короткие зёрна шума (земля, мелкие камни, сухая трава)
    const ng = 26 + v * 3; for (let k = 0; k < ng; k++) { const tk = (k < 6 ? R() * 0.5 + 0.5 : 1) * (k < 6 ? 0.02 : roll * (0.35 + Math.abs(R()) * 1.3)), gi = Math.floor(tk * sr), len = Math.floor(sr * (0.0008 + Math.abs(R()) * 0.0025)), amp = (0.25 + Math.abs(R()) * 0.55) * Math.exp(-tk / 0.12);
      let p = 0; for (let j = 0; j < len && gi + j < d.length; j++) { const n = R(); d[gi + j] += (n - p) * amp * (1 - j / len); p = n * 0.6; } }
  }
  else if (name.startsWith('gear')) { const v = +name.slice(4); scrape(0, 0.12 + v * 0.02, 0.22, 0.25); scrape(0.04, 0.08, 0.12, 0.5);
    if (v === 3) { let p = 0; const i0 = Math.floor(0.05 * sr); for (let i = 0; i < sr * 0.03; i++) { const n = R(); d[i0 + i] += (n - p) * 0.05 * Math.exp(-i / (sr * 0.006)); p = n * 0.3; } } }
}
// шаг: запись травы, негромко; run: 1 — бег, 0 — шаг, −1 — в приседе; чужие шаги — с громкостью и стороной
function stepSnd(run, vol, pan) {
  if (!AC || !S.sound) return; const g = (run > 0 ? 0.3 : run < 0 ? 0.08 : 0.17) * (vol == null ? 1 : vol), R = SND.pick('step');
  if (R) playBuf(R.b, AC.currentTime, g, (run > 0 ? 0.92 : 1) + Math.random() * 0.12, 5200, 0, { off: R.off, pan });
  else sfx('step' + ((Math.random() * 6) | 0), g);
  if (vol == null && run >= 0 && Math.random() < (run > 0 ? 0.45 : 0.2)) sfx('gear' + ((Math.random() * 4) | 0), run > 0 ? 0.09 : 0.05, 0.03);
}
const RECSFX = { magIn: 1.1, magOut: 1, boltBack: 1.1, boltFwd: 1.1, dry: 0.9, sel: 0.9, boltB2: 1.2, boltF2: 1.2 };
function sfx(name, gain, delay) {
  if (!AC || !S.sound) return;
  if (RECSFX[name]) { const R = SND.dec[name]; if (R) { playBuf(R.b, AC.currentTime + (delay || 0), (gain == null ? 0.7 : gain) * RECSFX[name], 0.97 + Math.random() * 0.06, null, 0.06, { off: R.off }); return; } name = { dry: 'click', sel: 'click', boltB2: 'boltBack', boltF2: 'boltFwd' }[name] || name; }
  if (!SFXB[name]) { const len = { dig: 0.45, breath: 1.25, rustle: 0.45, rip: 0.5, pouch: 0.3, whoosh: 0.3, magDrop: 0.4, step0: 0.3, step1: 0.3, step2: 0.3, step3: 0.3, step4: 0.3, step5: 0.3, shell0: 0.4, shell1: 0.4, shell2: 0.4 }[name] || 0.25; SFXB[name] = mkBuf(len, (d, sr) => sfxFill(name, d, sr)); }
  playBuf(SFXB[name], AC.currentTime + (delay || 0), (gain == null ? 0.7 : gain) * 0.9, 0.94 + Math.random() * 0.12, null, 0.12);
}
function applyCamera(dt) {
  const gy = terrainH(P.x, P.z);
  const run = P.sprint ? 2.2 : P.gunRun ? 1.5 : P.slide ? 0.2 : 1;
  const bob = AIM.mode === 'hip' ? Math.sin(P.bob * 2) * 0.035 * P.moving * run : 0;
  const sc = curScope(), rf = curRifle();
  const ironT = AIM.mode === 'scope' && sc.iron ? 1 : 0;
  AIM.blend += (ironT - AIM.blend) * Math.min(1, dt * 11);
  SHAKE.a *= Math.exp(-dt * 3.5);
  const shk = S.shake === false ? 0 : SHAKE.a;
  const shx = (vnoise(simT * 23, 3.1) - 0.5) * shk, shy = (vnoise(simT * 23, 8.7) - 0.5) * shk;
  P.leanV += ((P.stance === 2 || curRifle().mounted ? 0 : P.lean) - P.leanV) * Math.min(1, dt * 8);
  const lx = Math.cos(P.yaw) * 0.38 * P.leanV, lz = -Math.sin(P.yaw) * 0.38 * P.leanV;
  landDip *= Math.exp(-dt * 13);
  camera.position.set(P.x + lx, gy + P.eye + bob + P.jy - landDip - Math.abs(P.leanV) * 0.06 + (HOOK.camDY || 0) + (HOOK.climbY ? HOOK.climbY(P.x, P.z) : 0), P.z + lz);
  if (!FL.on) { FL.y *= Math.exp(-dt * 9); FL.p *= Math.exp(-dt * 9); }
  camera.rotation.y = P.yaw + FL.y - SW.x * 0.001 + shx;
  camera.rotation.x = P.pitch + FL.p + SW.y * 0.001 + REC.k + shy;
  camera.rotation.z = (HOOK.camRoll || 0) - P.leanV * 0.17 + (P.slide ? 0.06 * Math.sin(Math.PI * Math.min(1, P.slide.t / P.slide.T)) : 0);
  PUNCH *= Math.exp(-dt * 10);
  let fov = fovFor(AIM.mode) * (1 + PUNCH * 0.012);
  if (sc.iron && (AIM.mode === 'scope' || AIM.blend > 0.01)) fov = lerp(S.fov || 65, sc.fov, AIM.blend);
  if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
  // ===== оружие в руках: позиция, инерция, ходьба, бег, стойки, перезарядка, затвор, смена оружия, действия =====
  const hip = rf.type === 'rocket' && !rf.gl ? HIP_R : rf.type === 'sniper' ? HIP_S : rf.look === 'pya' ? HIP_P : rf.look === 'ags' ? HIP_A : HIP_I;
  const k = AIM.blend, U = (rifleHolder.children[0] || {}).userData || {}, vr = (rf.type === 'auto' && !rf.mounted ? 1 : 0.35) * (1 - k);
  VM.spr += ((P.sprint ? 1 : 0) - VM.spr) * Math.min(1, dt * (P.sprint ? 7 : 11));
  const prone = P.stance === 2, crawl = prone ? P.moving : 0;
  const mv = P.moving * (1 - k) * (run > 1 ? 1.6 : 1) * (prone ? 0 : 1);
  if (P.stance !== VM.st0) { VM.stT = 1; VM.stD = P.stance > VM.st0 ? 1 : -1; VM.st0 = P.stance; sfx('rustle', 0.5); }
  VM.stT = Math.max(0, VM.stT - dt * 2.6);
  // инерция: оружие отстаёт от поворота взгляда
  if (VM.py == null) { VM.py = P.yaw; VM.pp = P.pitch; }
  let dyw = P.yaw - VM.py; while (dyw > Math.PI) dyw -= TAU; while (dyw < -Math.PI) dyw += TAU;
  const dpt = P.pitch - VM.pp; VM.py = P.yaw; VM.pp = P.pitch;
  const lagK = (1 - k * 0.8) / Math.max(dt, 1e-3);
  VM.lx += (clamp(dyw * lagK * 0.012, -0.07, 0.07) - VM.lx) * Math.min(1, dt * 9);
  VM.ly += (clamp(dpt * lagK * 0.012, -0.06, 0.06) - VM.ly) * Math.min(1, dt * 9);
  VM.draw = Math.max(0, VM.draw - dt * 2.2);
  const dr = VM.draw * VM.draw * (3 - 2 * VM.draw);
  // действие (бинт, граната): оружие уходит вниз
  let actK = 0;
  if (VM.act) { const a = VM.act, u = a.t / a.dur; actK = clamp(Math.min(u / 0.18, (1 - u) / 0.18), 0, 1); actK = actK * actK * (3 - 2 * actK); }
  const aOpt = VM.act && VM.act.k === 'optic' ? actK : 0; if (aOpt) actK = 0;
  const bx = Math.sin(P.bob) * 0.014 * mv, by = -Math.abs(Math.cos(P.bob)) * 0.012 * mv;
  const bU = rf.type === 'sniper' && !rf.semi && cycleT > 0 && rf.cycle ? clamp(1 - cycleT / rf.cycle, 0, 1) : -1;
  const kA = bU >= 0 ? k * (1 - 0.8 * Math.sin(Math.PI * Math.min(1, bU * 1.15))) : k;   // при передёргивании затвора оружие уходит от глаза
  const ax = U.sightY != null && sc.iron ? 0 : ADS.x, ay = U.sightY != null && sc.iron ? -U.sightY : ADS.y, az = U.sightY != null && sc.iron ? -0.07 + (U.dotZ || 0) : ADS.z;
  rifleHolder.position.set(
    lerp(hip.x, ax, kA) - aOpt * 0.06 + bx - VM.lx * 0.25 + Math.sin(P.bob * 0.5) * 0.03 * crawl + VM.spr * 0.02,
    lerp(hip.y, ay, kA) + aOpt * 0.03 + by - VM.ly * 0.2 - VM.spr * 0.05 - landDip * 0.25 - VM.stT * 0.045 - dr * 0.28 - actK * 0.32 - crawl * 0.06 + (prone ? 0.01 * (1 - k) : 0),
    lerp(hip.z, az, kA) + REC.k * (k > 0.5 ? 0.25 : 0.6) + VM.spr * 0.03);
  rifleHolder.rotation.set(
    VMROT.x * vr + REC.k * (k > 0.5 ? 0.6 : 2) - VM.spr * 0.45 + VM.ly * 0.9 - dr * 0.9 - actK * 0.5 - crawl * 0.35 + VM.stT * VM.stD * 0.08,
    VM.spr * 0.75 + aOpt * 0.35 - VM.lx * 0.9 + crawl * 0.5 * Math.sin(P.bob * 0.5) + VMROT.y * vr,
    Math.sin(P.bob) * 0.02 * mv - aOpt * 0.7 - VM.lx * 0.6 + VM.stT * 0.12 + crawl * 0.25 + VMROT.z * vr);
  // перезарядка и затвор: кисти, магазин и рукоятка двигаются по ключам
  const Lr = U.L, Rr = U.R, sc2 = U.scale || 1;
  if (Lr) Lr.position.set(0, 0, 0); if (Rr) Rr.position.set(0, 0, 0);
  if (U.mag) { U.mag.position.copy(U.magRest); U.mag.rotation.set(0, 0, 0); U.mag.visible = !(rf.type === 'rocket' && !rf.gl && curTur().ammo <= 0 && reloadT <= 0); }
  if (U.bolt) U.bolt.position.copy(U.boltRest);
  if (reloadT > 0 && reloadDur > 0) {
    const u = clamp(1 - reloadT / reloadDur, 0, 1), P_ = vmReloadPose(rf, U, u);
    rifleHolder.rotation.z += P_.roll; rifleHolder.rotation.x += P_.pitch; rifleHolder.position.y += P_.dy; rifleHolder.position.x += P_.dx;
    if (Lr) Lr.position.copy(P_.hand);
    if (U.mag) { U.mag.position.add(P_.mag); U.mag.rotation.x = P_.magRot; U.mag.visible = P_.magVis; }
    if (U.bolt && P_.bolt) U.bolt.position.z += P_.bolt / sc2;
    VM.evs.forEach((e) => { if (!e.done && u >= e.u) { e.done = true; sfx(e.s, e.g || 0.7); } });
  }
  const bolt = rf.type === 'sniper' && !rf.semi && cycleT > 0 && rf.cycle ? clamp(1 - cycleT / rf.cycle, 0, 1) : -1;
  if (bolt >= 0 && Rr && U.boltGrabR) {   // рукой — к рукоятке затвора: вверх, назад, вперёд, вниз
    const e = kf(BOLT_K, bolt); Rr.position.copy(U.boltGrabR).multiplyScalar(e[0]); Rr.position.z += e[1] * 0.1; if (U.bolt) U.bolt.position.z += e[1] * 0.1 / sc2;
    rifleHolder.rotation.z += e[0] * 0.12; rifleHolder.position.y -= e[0] * 0.01;
    if (!VM.bc) { VM.bc = 1; } if (VM.bc === 1 && bolt > 0.3) { VM.bc = 2; sfx('boltB2', 0.6); } if (VM.bc === 2 && bolt > 0.55) { VM.bc = 3; sfx('boltF2', 0.65); }
  } else VM.bc = 0;
  vmActHands(dt, actK);
  if (Math.abs(FL.y) + Math.abs(FL.p) > 1e-3) { const cy = Math.cos(-FL.y), sy = Math.sin(-FL.y), px = rifleHolder.position.x, pz = rifleHolder.position.z; rifleHolder.position.x = px * cy + pz * sy; rifleHolder.position.z = -px * sy + pz * cy; rifleHolder.position.y -= FL.p * 0.25; rifleHolder.rotation.y -= FL.y; rifleHolder.rotation.x -= FL.p; }
  if (U.trit) U.trit.visible = LASER.on && !U.want;
  if (U.bip) U.bip.forEach((q) => { q.rotation.x = -1.35 * REST.bip; q.rotation.z = q.userData.sd * 0.25 * REST.bip; });
  if (VM.selT > 0) { VM.selT = Math.max(0, VM.selT - dt * 4); rifleHolder.rotation.z -= Math.sin(VM.selT * Math.PI) * 0.05; }
  if (AIM.mode === 'scope' && sc.iron && !sc.dot && U.sightY == null) rifleHolder.visible = AIM.blend < 0.8;
  if (rf.veh) rifleHolder.visible = false;   // наводчик техники: только прицел
}

/* ---------------- окружение ---------------- */
const AMB = { t: 3 };
function ambience(dt) {
  if (!AC || !S.sound || !started) return;
  AMB.t -= dt; if (AMB.t > 0) return;
  const W = WEATHER[S.weather] || {}, t = AC.currentTime;
  if (!W.night && !W.rain) {
    AMB.t = 7 + Math.random() * 14;
    const f0 = 2600 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) tone(t + i * (0.09 + Math.random() * 0.05), f0 * (1 + (Math.random() - 0.5) * 0.15), 0.07, 0.014, 'sine', f0 * (0.75 + Math.random() * 0.5));
    if (Math.random() < 0.25) { const f = 1100 + Math.random() * 300; tone(t + 0.6, f, 0.35, 0.02, 'sine', f * 1.6); tone(t + 1.0, f * 1.5, 0.3, 0.015, 'sine', f); }
  } else if (W.night) {
    AMB.t = 0.8 + Math.random() * 2.2;
    for (let i = 0; i < 3; i++) tone(t + i * 0.07, 4300 + Math.random() * 500, 0.035, 0.012, 'sine');
  } else AMB.t = 5;
}
function updateEnv(dt) {
  ambience(dt);
  const w = windAt(P.z, simT);
  grassU.uTime.value = simT; grassU.uCam.value.copy(camera.position);
  grassU.uNear.value = lerp(grassU.uNear.value, P.stance === 2 ? 6 : P.stance === 1 ? 3.2 : 2.4, dt * 3);
  grassU.uWind.value.set(w[0] * 0.035, w[1] * 0.035);
  updateGrass(P.x, P.z); updateFoliage(dt);
  sky.position.copy(camera.position);
  if (Q.sh) {
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), st = 96 / Q.sh * 4;
    const cx = Math.round((camera.position.x + fx * 26) / st) * st, cz = Math.round((camera.position.z + fz * 26) / st) * st;
    sun.target.position.set(cx, terrainH(cx, cz), cz);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 220);
  } else sun.position.copy(SUN_DIR);
  for (const s of socks) {
    const ww = windAt(s.z, simT);
    const sp = ww[2];
    const yaw = Math.atan2(-ww[1], ww[0]);
    const droop = (1 - smooth(0.3, 8, sp)) * 1.25;
    const fl = Math.sin(simT * (3 + sp) + s.ph) * (0.04 + sp * 0.012);
    s.pv.rotation.set(0, yaw + fl, -droop + fl * 0.5);
  }
  for (const T of targets) if (T.kind === 'steel' && (T.swing || T.swingV)) {
    T.swingV += (-25 * T.swing - 1.2 * T.swingV) * dt;
    T.swing += T.swingV * dt;
    if (Math.abs(T.swing) < 1e-4 && Math.abs(T.swingV) < 1e-3) { T.swing = 0; T.swingV = 0; }
    T.pivot.rotation.x = -T.swing;
  }
  if (rain.l.visible) {
    const p = rain.pos, sd = rain.seeds, c = camera.position, fall = (simT * 11) % 20;
    for (let i = 0; i < RAIN_N; i++) {
      let y = sd[i * 3 + 1] - fall; if (y < 0) y += 20;
      const x = c.x + sd[i * 3] + w[0] * 0.06 * y, z = c.z + sd[i * 3 + 2] + w[1] * 0.06 * y, yy = c.y - 6 + y;
      p[i * 6] = x; p[i * 6 + 1] = yy; p[i * 6 + 2] = z;
      p[i * 6 + 3] = x - w[0] * 0.03; p[i * 6 + 4] = yy - 0.45; p[i * 6 + 5] = z - w[1] * 0.03;
    }
    rain.geo.attributes.position.needsUpdate = true;
  }
  if (AC && windGain && S.sound) {
    windGain.gain.setTargetAtTime(Math.min(0.25, 0.01 + w[2] * 0.018), AC.currentTime, 0.3);
    rainGain.gain.setTargetAtTime(rain.l.visible ? 0.06 : 0, AC.currentTime, 0.5);
  }
  flash.material.opacity = Math.max(0, flash.material.opacity - dt * 14);
}

/* ---------------- HUD ---------------- */
const compass = $('compass'), cctx = compass.getContext('2d');
const DIRS = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
function drawCompass(bearing) {
  const W = compass.width, H = compass.height; cctx.clearRect(0, 0, W, H);
  cctx.fillStyle = 'rgba(14,18,11,.45)'; cctx.fillRect(0, 0, W, H);
  const span = 90, pxd = W / span;
  cctx.strokeStyle = '#e6ebd6'; cctx.fillStyle = '#e6ebd6'; cctx.textAlign = 'center'; cctx.font = '600 20px sans-serif'; cctx.lineWidth = 2;
  const start = Math.floor((bearing - span / 2) / 5) * 5;
  for (let d = start; d <= bearing + span / 2; d += 5) {
    const x = W / 2 + (d - bearing) * pxd, dd = ((d % 360) + 360) % 360;
    const big = dd % 45 === 0, mid = dd % 15 === 0;
    cctx.beginPath(); cctx.moveTo(x, H); cctx.lineTo(x, H - (big ? 18 : mid ? 12 : 6)); cctx.stroke();
    if (big) { cctx.fillStyle = dd === 0 ? '#f2a93b' : '#e6ebd6'; cctx.fillText(DIRS[dd / 45], x, 24); }
    else if (mid) { cctx.fillStyle = '#a7b08f'; cctx.font = '16px sans-serif'; cctx.fillText(String(dd), x, 22); cctx.font = '600 20px sans-serif'; }
  }
  cctx.fillStyle = '#f2a93b'; cctx.beginPath(); cctx.moveTo(W / 2 - 8, H); cctx.lineTo(W / 2 + 8, H); cctx.lineTo(W / 2, H - 12); cctx.fill();
}
let wxT = 0;
function updateHUD(dt) {
  const bearing = ((-P.yaw / DEG) % 360 + 360) % 360;
  drawCompass(bearing);
  $('stamina').firstChild.style.transform = 'scaleX(' + BR.stamina.toFixed(3) + ')';
  $('stamina').firstChild.style.background = BR.gasp > 0 ? '#ff7a5c' : '#cfe3a8';
  const st = [stOf().name];
  if (reloadT > 0) st.push('перезарядка'); else if (cycleT > 0 && !curRifle().semi) st.push('затвор');
  if (P.sprint) st.push('бег'); else if (P.gunRun) st.push('бег, огонь'); else if (P.slide) st.push('подкат');
  if (BR.hold && BR.gasp <= 0 && AIM.mode === 'scope') st.push('дыхание задержано');
  if (BR.gasp > 0) st.push('отдышка');
  if (REST.kind) st.push(REST.kind === 'bipod' ? 'на сошках' : REST.kind === 'rest' ? 'упор' : 'упор лёжа');
  if ((P.fat || 0) > 0.5) st.push('устал');
  $('state').textContent = st.join(' · ');
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
  if (LRF.t > 0) LRF.t -= dt;
  wxT -= dt;
  if (wxT <= 0) {
    wxT = 0.25;
    const w = windAt(P.z, simT);
    const from = w[3] + Math.PI;
    let clock = Math.round(((from / TAU) * 12) % 12); if (clock <= 0) clock += 12;
    const toDeg = w[3] / DEG;
    const train = S.mode === 'train';
    $('wx').innerHTML =
      '<div class="k">' + WEATHER[S.weather].name + '</div>' +
      (train
        ? '<div class="wind"><svg viewBox="0 0 20 20" style="transform:rotate(' + (toDeg - bearing).toFixed(0) + 'deg)"><path d="M10 17V3M5 8l5-5 5 5"/></svg>' + w[2].toFixed(1) + ' м/с · на ' + clock + ' ч</div>'
        : '<div class="wind">ветер — по флажкам</div>') +
      COND.t + '°C · ' + COND.p + ' мм · ' + COND.h + '%<br>ρ ' + COND.rho.toFixed(3) + ' кг/м³';
  }
}

/* ---------------- оверлей: прицел, бинокль ---------------- */
const ov = $('ov'), o = ov.getContext('2d');
let OVD = 1;
function resize() {
  const w = innerWidth, h = innerHeight;
  setRes(DR.pr);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  camB.aspect = w / h; camB.updateProjectionMatrix();
  OVD = Math.min(window.devicePixelRatio || 1, 2);
  ov.width = Math.round(w * OVD); ov.height = Math.round(h * OVD);
}
window.addEventListener('resize', resize);
function mrPx() { return (ov.height / 2) / Math.tan(camera.fov * DEG / 2) * 0.001; } // пикселей на 1 мрад
function line(cx, cy, k, x1, y1, x2, y2) { o.beginPath(); o.moveTo(cx + x1 * k, cy + y1 * k); o.lineTo(cx + x2 * k, cy + y2 * k); o.stroke(); }
function dot(cx, cy, k, x, y, r) { o.beginPath(); o.arc(cx + x * k, cy + y * k, Math.max(r * k, 1.3 * OVD), 0, TAU); o.fill(); }
function label(cx, cy, k, x, y, t, size) { o.font = (size || 10) * OVD + 'px sans-serif'; o.fillText(t, cx + x * k, cy + y * k); }

function drawReticle(type, cx, cy, k, R) {
  const lw = 1.2 * OVD;
  o.lineWidth = lw; o.strokeStyle = o.fillStyle = LASER.on ? 'rgba(255,58,36,.95)' : 'rgba(8,8,8,.95)'; o.textAlign = 'center'; o.textBaseline = 'middle';
  if (LASER.on) { o.shadowColor = 'rgba(255,40,20,.85)'; o.shadowBlur = 4 * OVD; }
  const E = R / k + 5;  // до края поля зрения, мрад
  if (type === 'mildot' || type === 'lpvo') {
    line(cx, cy, k, -E, 0, E, 0); line(cx, cy, k, 0, -E, 0, E);
    o.lineWidth = Math.max(lw, 0.5 * k);
    line(cx, cy, k, -E, 0, -5, 0); line(cx, cy, k, 5, 0, E, 0); line(cx, cy, k, 0, 5, 0, E); line(cx, cy, k, 0, -E, 0, -5);
    for (let i = -4; i <= 4; i++) if (i) { dot(cx, cy, k, i, 0, 0.125); dot(cx, cy, k, 0, i, 0.125); }
    if (type === 'lpvo') { o.fillStyle = 'rgba(255,50,30,.95)'; o.shadowColor = 'rgba(255,50,30,.8)'; o.shadowBlur = 5 * OVD; o.beginPath(); o.arc(cx, cy, Math.max(1.6 * OVD, 0.18 * k), 0, TAU); o.fill(); o.shadowBlur = 0; }
  } else if (type === 'moa') {
    const m = UNIT.moa / 0.001;
    line(cx, cy, k, -E, 0, E, 0); line(cx, cy, k, 0, -E, 0, E);
    for (let i = -30; i <= 30; i += 2) if (i) {
      const big = i % 10 === 0, s = big ? 1.2 : 0.6;
      line(cx, cy, k, i * m, -s * m, i * m, s * m); line(cx, cy, k, -s * m, i * m, s * m, i * m);
      if (big && k * m > 1.2 * OVD) { label(cx, cy, k, i * m, -3 * m, String(Math.abs(i))); label(cx, cy, k, -3.5 * m, i * m, String(Math.abs(i))); }
    }
    o.lineWidth = Math.max(lw, 1.2 * m * k);
    line(cx, cy, k, -E, 0, -32 * m, 0); line(cx, cy, k, 32 * m, 0, E, 0); line(cx, cy, k, 0, 32 * m, 0, E); line(cx, cy, k, 0, -E, 0, -32 * m);
  } else if (type === 'tree') {
    o.lineWidth = lw * 0.9;
    line(cx, cy, k, -10, 0, -0.3, 0); line(cx, cy, k, 0.3, 0, 10, 0); line(cx, cy, k, 0, -5, 0, -0.3); line(cx, cy, k, 0, 0.3, 0, 10);
    dot(cx, cy, k, 0, 0, 0.05);
    for (let i = -50; i <= 50; i++) if (i) {
      const v = i / 5, big = i % 5 === 0;
      const s = big ? 0.25 : 0.1;
      line(cx, cy, k, v, -s, v, s);
      if (v > -5) line(cx, cy, k, -s, v, s, v);
      if (big && i % 10 === 0 && k > 6 * OVD) { label(cx, cy, k, v, -0.6, String(Math.abs(v)), 9); if (v > 0) label(cx, cy, k, -0.7, v, String(v), 9); }
    }
    for (let r = 1; r <= 10; r++) { const n = Math.min(r + 1, 7); for (let j = -n; j <= n; j++) if (j) dot(cx, cy, k, j, r, 0.06); }
    o.lineWidth = Math.max(lw * 2.5, 0.35 * k);
    line(cx, cy, k, -E, 0, -12, 0); line(cx, cy, k, 12, 0, E, 0); line(cx, cy, k, 0, 12, 0, E); line(cx, cy, k, 0, -E, 0, -7);
  } else if (type === 'acog') {
    const rf = curRifle(), st = curTur(), base = stdElev(rf, st.drum * 100);
    o.lineWidth = Math.max(lw * 2.4, 0.3 * k); line(cx, cy, k, -E, 0, -7, 0); line(cx, cy, k, 7, 0, E, 0); line(cx, cy, k, 0, 7, 0, E);
    o.lineWidth = lw; line(cx, cy, k, -7, 0, -1.6, 0); line(cx, cy, k, 1.6, 0, 7, 0); line(cx, cy, k, 0, 1.6, 0, 7);
    for (let i = 1; i <= 6; i++) { line(cx, cy, k, i, -0.35, i, 0.35); line(cx, cy, k, -i, -0.35, -i, 0.35); }
    // отметки превышения для следующих сотен метров от выставленной дальности
    for (let n = 1; n <= 4; n++) {
      const D = (st.drum + n) * 100; if (st.drum + n > (curScope().drumMax || 8)) break;
      const off = (stdElev(rf, D) - base) * 1000 + 1.6; line(cx, cy, k, -1.1, off, 1.1, off);
      o.font = Math.max(9, 10 * OVD) + 'px sans-serif'; o.fillText(String(st.drum + n), cx + 2.2 * k, cy + off * k);
    }
    o.strokeStyle = 'rgba(255,60,30,.97)'; o.shadowColor = 'rgba(255,60,30,.9)'; o.shadowBlur = 7 * OVD; o.lineWidth = Math.max(lw * 1.8, 0.28 * k);
    o.beginPath(); o.moveTo(cx - 1.5 * k, cy + 1.9 * k); o.lineTo(cx, cy); o.lineTo(cx + 1.5 * k, cy + 1.9 * k); o.stroke(); o.shadowBlur = 0;
  } else if (type === 'pso') {
    const t = UNIT.thou / 0.001; // тысячная в мрад
    // боковая шкала поправок
    for (let i = -10; i <= 10; i++) if (i) {
      const big = i % 5 === 0;
      line(cx, cy, k, i * t, (big ? -1 : -0.5) * t, i * t, 0);
      if (i % 10 === 0) label(cx, cy, k, i * t, -1.8 * t, '10', 11);
    }
    // дальномерная шкала под цель 1,7 м (200–1000 м)
    const bx = -11 * t, by = 8 * t;
    o.lineWidth = lw; line(cx, cy, k, bx, by, bx + 8 * t, by);
    o.setLineDash([2 * OVD, 2 * OVD]); o.beginPath();
    for (let D = 200; D <= 1000; D += 25) { const x = bx + (D - 200) / 800 * 8 * t, h = 1.7 / D * 1000; const X = cx + x * k, Y = cy + (by - h) * k; if (D === 200) o.moveTo(X, Y); else o.lineTo(X, Y); }
    o.stroke(); o.setLineDash([]);
    for (let D = 200; D <= 1000; D += 200) { const x = bx + (D - 200) / 800 * 8 * t; line(cx, cy, k, x, by, x, by + 0.4 * t); label(cx, cy, k, x, by + 1.3 * t, String(D / 100), 10); }
    // главный и дополнительные угольники (подсветка)
    o.strokeStyle = 'rgba(255,70,30,.95)'; o.lineWidth = Math.max(lw * 1.6, 0.25 * k);
    const chev = (y, s) => { o.beginPath(); o.moveTo(cx - s * k, cy + (y + 1.6 * s) * k); o.lineTo(cx, cy + y * k); o.lineTo(cx + s * k, cy + (y + 1.6 * s) * k); o.stroke(); };
    chev(0, 1.05);
    o.lineWidth = lw; line(cx, cy, k, 0, 1.68, 0, 4.0);
    const rf = curRifle(), base = stdElev(rf, 1000);
    [1100, 1200, 1300].forEach((D) => { const off = (stdElev(rf, D) - base) * 1000; chev(off, 0.55); });
  }
}
function drawPGO(cx, cy, k) {
  const t = UNIT.thou / 0.001;
  o.strokeStyle = o.fillStyle = LASER.on ? 'rgba(255,58,36,.95)' : 'rgba(12,12,12,.95)'; o.lineWidth = 1.3 * OVD; if (LASER.on) { o.shadowColor = 'rgba(255,40,20,.85)'; o.shadowBlur = 4 * OVD; } o.textAlign = 'center'; o.textBaseline = 'middle';
  const el = HOOK.rocketElev || (() => 0);
  line(cx, cy, k, 0, -6 * t, 0, el(500) * 1000 + 3 * t);
  for (let D = 100; D <= 500; D += 100) {
    const y = el(D) * 1000;
    o.beginPath(); o.moveTo(cx - 1.4 * t * k, cy + (y + 1.4 * t) * k); o.lineTo(cx, cy + y * k); o.lineTo(cx + 1.4 * t * k, cy + (y + 1.4 * t) * k); o.stroke();
    if (D > 100) label(cx, cy, k, -3.2 * t, y + 0.6 * t, String(D / 100), 11);
    if (D % 200 === 0 || D === 300 || D === 500) for (let i = -3; i <= 3; i++) if (i) line(cx, cy, k, i * 10 * t, y, i * 10 * t, y + (i % 2 ? 0.8 : 1.5) * t);
  }
  // дальномерная шкала под цель высотой 2,4 м (боевой робот)
  const bx = -28 * t, by = 22 * t; line(cx, cy, k, bx, by, bx + 16 * t, by);
  o.beginPath();
  for (let D = 200; D <= 500; D += 20) { const x = bx + (D - 200) / 300 * 16 * t, h = 2.4 / D * 1000; const X = cx + x * k, Y = cy + (by - h) * k; if (D === 200) o.moveTo(X, Y); else o.lineTo(X, Y); }
  o.stroke();
  for (let D = 200; D <= 500; D += 100) { const x = bx + (D - 200) / 300 * 16 * t; line(cx, cy, k, x, by, x, by + 0.6 * t); label(cx, cy, k, x, by + 1.8 * t, String(D / 100), 10); }
}
const HOLO = { t: -1, d: null };
function drawHolo(W, H, k) {
  const cx = W / 2, cy = H / 2;
  const vg = o.createRadialGradient(cx, cy, Math.min(W, H) * 0.3, cx, cy, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(255,90,40,0.03)'); vg.addColorStop(1, 'rgba(40,8,0,0.6)'); o.fillStyle = vg; o.fillRect(0, 0, W, H);
  o.fillStyle = 'rgba(255,120,60,0.05)'; for (let y = 0; y < H; y += 4 * OVD) o.fillRect(0, y, W, OVD);
  const col = 'rgba(255,150,80,0.95)';
  o.strokeStyle = col; o.fillStyle = col; o.lineWidth = 1.4 * OVD; o.textAlign = 'center'; o.textBaseline = 'middle';
  o.beginPath(); o.arc(cx, cy, 6 * k, 0, TAU); o.stroke();
  o.beginPath(); o.arc(cx, cy, 1.4 * OVD, 0, TAU); o.fill();
  [-1, 1].forEach((sg) => { line(cx, cy, k, sg * 8, 0, sg * 30, 0); line(cx, cy, k, 0, sg * 8, 0, sg * (sg > 0 ? 30 : 14)); for (let i = 10; i <= 30; i += 5) line(cx, cy, k, sg * i, -0.8, sg * i, 0.8); });
  for (let i = 10; i <= 30; i += 5) line(cx, cy, k, -0.8, i, 0.8, i);
  if (simT - HOLO.t > 0.2 || simT < HOLO.t) { HOLO.t = simT; HOLO.d = rangeAt(); }
  const rf = curRifle();
  o.font = '600 ' + 13 * OVD + 'px monospace';
  if (HOLO.d) {
    const need = rf.type === 'rocket' ? (HOOK.rocketElev ? HOOK.rocketElev(HOLO.d) : 0) : stdElev(rf, HOLO.d) + zeroAngle(rf) - zeroAngle(rf);
    const off = (need - elevRad()) * 1000;
    const y = cy + off * k;
    o.beginPath(); o.moveTo(cx, y - 6 * OVD); o.lineTo(cx + 6 * OVD, y); o.lineTo(cx, y + 6 * OVD); o.lineTo(cx - 6 * OVD, y); o.closePath(); o.stroke();
    o.fillText('Д ' + Math.round(HOLO.d) + ' м', cx + 70 * OVD, cy - 22 * OVD);
    o.fillText('▼ ' + off.toFixed(1) + ' мрад', cx + 70 * OVD, cy - 6 * OVD);
  } else o.fillText('Д ---', cx + 70 * OVD, cy - 22 * OVD);
  const st = curTur();
  o.fillText(AIM.zoom.toFixed(1).replace('.0', '') + '×   ' + (reloadT > 0 ? 'ПЕРЕЗАРЯДКА' : st.ammo + '/' + rf.mag), cx, H - 34 * OVD);
  o.font = 11 * OVD + 'px monospace'; o.fillText('БАЛЛИСТИЧЕСКИЙ ВЫЧИСЛИТЕЛЬ · ◆ — точка попадания', cx, 70 * OVD);
}
function rrPath(x, y, w, h, r) { o.moveTo(x + r, y); o.arcTo(x + w, y, x + w, y + h, r); o.arcTo(x + w, y + h, x, y + h, r); o.arcTo(x, y + h, x, y, r); o.arcTo(x, y, x + w, y, r); o.closePath(); }
// настоящий коллиматор: корпус с окном, стекло с бликом, подсвеченная марка с параллаксом
function drawCollimator(W, H) {
  const a = clamp((AIM.blend - 0.3) / 0.7, 0, 1); if (a < 0.02) return;
  const sc = curScope(), holo = !!sc.holo, cx = W / 2, cy = H / 2;
  const ww = H * (holo ? 0.92 : 0.78), wh = H * (holo ? 0.52 : 0.44), f = H * 0.016, r = H * 0.045;
  const night = !!(WEATHER[S.weather] && WEATHER[S.weather].night);
  o.save(); o.globalAlpha = a;
  o.beginPath(); rrPath(cx - ww / 2 - f, cy - wh / 2 - f, ww + 2 * f, wh + 2 * f, r + f); rrPath(cx - ww / 2, cy - wh / 2, ww, wh, r);
  const mg = o.createLinearGradient(0, cy - wh / 2 - f, 0, cy + wh / 2 + f); mg.addColorStop(0, '#34373b'); mg.addColorStop(0.5, '#151618'); mg.addColorStop(1, '#26282b');
  o.fillStyle = mg; o.fill('evenodd');
  o.beginPath(); rrPath(cx - ww / 2, cy - wh / 2, ww, wh, r); o.strokeStyle = 'rgba(170,180,190,.3)'; o.lineWidth = 1.3 * OVD; o.stroke();
  o.fillStyle = 'rgba(110,150,200,.05)'; o.fill();
  o.save(); o.clip(); const gl = o.createLinearGradient(cx - ww / 2, cy - wh / 2, cx - ww * 0.1, cy + wh / 2); gl.addColorStop(0, 'rgba(255,255,255,.13)'); gl.addColorStop(0.35, 'rgba(255,255,255,0)'); o.fillStyle = gl; o.fillRect(cx - ww / 2, cy - wh / 2, ww, wh); o.restore();
  // марка: небольшой параллакс от отдачи и тряски
  const px = cx + SW.x * 0.06 * OVD, py = cy - REC.k * 260 * OVD + SW.y * 0.06 * OVD;
  o.shadowColor = 'rgba(255,40,28,.95)'; o.shadowBlur = (night ? 12 : 7) * OVD; o.fillStyle = 'rgba(255,48,32,.97)'; o.strokeStyle = 'rgba(255,48,32,.95)';
  o.beginPath(); o.arc(px, py, (holo ? 2.2 : 3.8) * OVD, 0, TAU); o.fill();
  if (holo) {
    const rr = H * 0.085; o.lineWidth = 2 * OVD; o.beginPath(); o.arc(px, py, rr, 0, TAU); o.stroke();
    o.lineWidth = 2 * OVD; [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, y]) => { o.beginPath(); o.moveTo(px + x * rr, py + y * rr); o.lineTo(px + x * (rr + H * 0.028), py + y * (rr + H * 0.028)); o.stroke(); });
  }
  o.restore();
}
// марка коллиматора поверх 3D-корпуса прицела
function drawDot(W, H) {
  const a = clamp((AIM.blend - 0.5) / 0.5, 0, 1); if (a < 0.02) return;
  const sc = curScope(), holo = !!sc.holo, night = !!(WEATHER[S.weather] && WEATHER[S.weather].night);
  const px = W / 2 + SW.x * 0.06 * OVD, py = H / 2 - REC.k * 200 * OVD + SW.y * 0.06 * OVD;
  o.save(); o.globalAlpha = a; o.shadowColor = 'rgba(255,40,28,.95)'; o.shadowBlur = (night ? 12 : 6) * OVD; o.fillStyle = 'rgba(255,48,32,.97)'; o.strokeStyle = 'rgba(255,48,32,.9)';
  o.beginPath(); o.arc(px, py, (holo ? 1.8 : 2.8) * OVD, 0, TAU); o.fill();
  if (holo) { const rr = H * 0.07; o.lineWidth = 1.6 * OVD; o.beginPath(); o.arc(px, py, rr, 0, TAU); o.stroke(); [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([x, y]) => { o.beginPath(); o.moveTo(px + x * rr, py + y * rr); o.lineTo(px + x * (rr + H * 0.022), py + y * (rr + H * 0.022)); o.stroke(); }); }
  o.restore();
}
// открытый прицел: размытый целик крупным планом и чёткая мушка с намушником
function drawIronSights(W, H) {
  const a = clamp((AIM.blend - 0.35) / 0.65, 0, 1); if (a < 0.02) return;
  const id = curScope().id, cx = W / 2, cy = H / 2 + REC.k * 120 * OVD, u = H / 78;
  const night = !!(WEATHER[S.weather] && WEATHER[S.weather].night), lit = night ? 0.55 : 1;
  o.save(); o.globalAlpha = a;
  const shade = (y0, y1) => { const g = o.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgb(' + (46 * lit | 0) + ',' + (45 * lit | 0) + ',' + (43 * lit | 0) + ')'); g.addColorStop(0.18, 'rgb(' + (24 * lit | 0) + ',' + (24 * lit | 0) + ',' + (23 * lit | 0) + ')'); g.addColorStop(1, 'rgb(10,10,10)'); return g; };
  if (id === 'iron_m4') {
    // диоптр: кольцо вокруг отверстия, мушка в треугольном щитке
    const R0 = 3.3 * u, R1 = 17 * u;
    const rg = o.createRadialGradient(cx, cy, R0 * 0.8, cx, cy, R1); rg.addColorStop(0, 'rgba(8,8,8,0)'); rg.addColorStop(0.2, 'rgba(8,8,8,.5)'); rg.addColorStop(0.3, 'rgba(10,10,10,.96)'); rg.addColorStop(1, 'rgba(14,14,14,.98)');
    o.fillStyle = rg; o.beginPath(); o.arc(cx, cy, R1, 0, TAU); o.fill();
    o.fillStyle = shade(cy, cy + 30 * u); o.beginPath(); rrPath(cx - 14 * u, cy + 12 * u, 28 * u, 30 * u, 4 * u); o.fill();
    o.fillStyle = '#0b0b0b'; o.fillRect(cx - 0.55 * u, cy - 0.2 * u, 1.1 * u, 6.5 * u);
    o.fillRect(cx - 3.3 * u, cy - 3 * u, 1.1 * u, 9 * u); o.fillRect(cx + 2.2 * u, cy - 3 * u, 1.1 * u, 9 * u);
    o.fillStyle = 'rgba(190,190,180,.25)'; o.fillRect(cx - 0.55 * u, cy - 0.2 * u, 0.25 * u, 6 * u);
  } else {
    const hood = id === 'iron_pkm' || id === 'iron_kord';
    const sh = 12.5 * u, nw = 3.1 * u, nd = 5.4 * u;
    o.shadowColor = 'rgba(0,0,0,.8)'; o.shadowBlur = 5 * OVD;
    o.fillStyle = shade(cy, H);
    o.beginPath(); o.moveTo(cx - sh, cy); o.lineTo(cx - nw, cy); o.lineTo(cx - nw * 0.55, cy + nd); o.lineTo(cx + nw * 0.55, cy + nd); o.lineTo(cx + nw, cy); o.lineTo(cx + sh, cy); o.lineTo(cx + sh + 0.8 * u, cy + 1.2 * u); o.lineTo(cx + sh * 1.5, H); o.lineTo(cx - sh * 1.5, H); o.lineTo(cx - sh - 0.8 * u, cy + 1.2 * u); o.closePath(); o.fill();
    o.shadowBlur = 0;
    // блик на кромке и риски шкалы дальности
    o.strokeStyle = 'rgba(200,200,190,.28)'; o.lineWidth = 1.2 * OVD; o.beginPath(); o.moveTo(cx - sh, cy + 0.4 * u); o.lineTo(cx - nw, cy + 0.4 * u); o.moveTo(cx + nw, cy + 0.4 * u); o.lineTo(cx + sh, cy + 0.4 * u); o.stroke();
    o.strokeStyle = 'rgba(230,230,220,.16)'; o.lineWidth = 1 * OVD;
    for (let i = 0; i < 6; i++) { const x = cx + (nw + 2.2 * u + i * 2 * u); o.beginPath(); o.moveTo(x, cy + 2.2 * u); o.lineTo(x, cy + (i % 2 ? 3.2 : 4.2) * u); o.moveTo(2 * cx - x, cy + 2.2 * u); o.lineTo(2 * cx - x, cy + (i % 2 ? 3.2 : 4.2) * u); o.stroke(); }
    // мушка и намушник
    o.fillStyle = '#0a0a0a'; o.fillRect(cx - 0.65 * u, cy, 1.3 * u, nd + 0.5 * u);
    o.fillStyle = 'rgba(200,200,190,.3)'; o.fillRect(cx - 0.65 * u, cy, 0.25 * u, nd);
    o.fillStyle = '#0d0d0d'; o.fillRect(cx - 2.9 * u, cy - 2.2 * u, 1.0 * u, nd + 2.2 * u); o.fillRect(cx + 1.9 * u, cy - 2.2 * u, 1.0 * u, nd + 2.2 * u);
    if (hood) { o.strokeStyle = '#0b0b0b'; o.lineWidth = 1.2 * u; o.beginPath(); o.arc(cx, cy + 2.4 * u, 3.5 * u, Math.PI * 1.05, Math.PI * 1.95); o.stroke(); }
  }
  o.restore();
}
// прицел наводчика техники. Без оптики — экранная марка по оси ствола; в оптике — сетка ПП-61АМ (БТР-80) или 3× («Тигр»)
function drawVehSight(W, H, k, sc) {
  const rf = curRifle(), st = curTur(), cx = W / 2, cy = H / 2, scope = AIM.mode === 'scope';
  const base = stdElev(rf, 100), T = UNIT.thou / 0.001;
  const mark = (D) => (stdElev(rf, D) - base) * 1000;
  o.save(); o.textAlign = 'center'; o.textBaseline = 'middle';
  if (!scope) {
    // экранная марка: перекрестие с разрывом, шкала дальности под центром, отметки упреждения
    const c = 'rgba(160,255,150,.95)', sh = 'rgba(0,0,0,.65)', g = 7 * OVD, L = 30 * OVD;
    const seg = (x1, y1, x2, y2, w) => { o.lineWidth = (w || 1.6) * OVD + 2 * OVD; o.strokeStyle = sh; o.beginPath(); o.moveTo(x1, y1); o.lineTo(x2, y2); o.stroke(); o.lineWidth = (w || 1.6) * OVD; o.strokeStyle = c; o.beginPath(); o.moveTo(x1, y1); o.lineTo(x2, y2); o.stroke(); };
    seg(cx - L - g, cy, cx - g, cy, 2); seg(cx + g, cy, cx + L + g, cy, 2); seg(cx, cy - L - g, cx, cy - g, 2); seg(cx, cy + g, cx, cy + g + L * 0.5, 1.4);
    o.fillStyle = c; o.beginPath(); o.arc(cx, cy, 1.6 * OVD, 0, TAU); o.fill();
    for (let i = 1; i <= 2; i++) { const x = i * 10 * T * k; if (x < 40 * OVD) continue; seg(cx - x, cy - 3 * OVD, cx - x, cy + 3 * OVD, 1.2); seg(cx + x, cy - 3 * OVD, cx + x, cy + 3 * OVD, 1.2); }
  } else {
    // окуляр: чёрное поле, светлый круг, сетка
    const R = Math.min(W, H) * 0.46;
    o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'destination-out'; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill(); o.globalCompositeOperation = 'source-over';
    const vg = o.createRadialGradient(cx, cy, R * 0.72, cx, cy, R); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.9)'); o.fillStyle = vg; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill();
    o.fillStyle = 'rgba(150,200,120,.05)'; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill();
    o.save(); o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.clip();
    o.strokeStyle = o.fillStyle = 'rgba(10,10,10,.95)'; o.lineWidth = 1.3 * OVD; o.font = 10 * OVD + 'px sans-serif';
    const E = R / k + 5;
    if (sc.ret === 'pp61') {
      // центральный угольник, шкала боковых поправок через 5 тыс., шкалы дальности: слева КПВТ, справа ПКТ
      o.lineWidth = 1.8 * OVD; o.beginPath(); o.moveTo(cx - 3 * T * k, cy + 3.5 * T * k); o.lineTo(cx, cy); o.lineTo(cx + 3 * T * k, cy + 3.5 * T * k); o.stroke();
      o.lineWidth = 1.2 * OVD; line(cx, cy, k, -E, 0, -8 * T, 0); line(cx, cy, k, 8 * T, 0, E, 0); line(cx, cy, k, 0, -E, 0, -6 * T);
      for (let i = 5; i <= 40; i += 5) { const h = i % 10 ? 1.2 : 2.2; line(cx, cy, k, i * T, -h * T, i * T, 0); line(cx, cy, k, -i * T, -h * T, -i * T, 0); if (i % 10 === 0) { label(cx, cy, k, i * T, -4.2 * T, String(i / 10 | 0), 9); label(cx, cy, k, -i * T, -4.2 * T, String(i / 10 | 0), 9); } }
      const scale = (w, x0, ds, side) => { const r = RIFLES.find((q) => q.id === w) || rf, b0 = stdElev(r, 100); ds.forEach((D) => { const y = (stdElev(r, D) - b0) * 1000; const big = D % 400 === 0 || D % 500 === 0; line(cx, cy, k, x0, y, x0 + side * (big ? 4 : 2) * T, y); if (big) label(cx, cy, k, x0 + side * 7 * T, y, String(D / 100), 9); }); line(cx, cy, k, x0, 0, x0, (stdElev(r, ds[ds.length - 1]) - b0) * 1000); };
      const pri = rf.id === 'pkt' ? (HOOK.vehPri ? HOOK.vehPri() : 'kpvt') : rf.id; o.lineWidth = rf.id === pri ? 1.6 * OVD : 1 * OVD; scale(pri, -12 * T, [200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000], -1);
      o.lineWidth = rf.id === 'pkt' ? 1.6 * OVD : 1 * OVD; scale('pkt', 12 * T, [200, 300, 400, 500, 600, 700, 800, 1000, 1200, 1500], 1);
      o.font = '600 ' + 9 * OVD + 'px sans-serif'; label(cx, cy, k, -14 * T, -8 * T, pri === '2a42' ? '2А42' : 'КПВТ', 9); label(cx, cy, k, 14 * T, -8 * T, 'ПКТ', 9);
    } else {
      // «Корд»: перекрестие, дальномерные риски по высоте 1,7 м, шкала дальности по центру
      line(cx, cy, k, -E, 0, -2 * T, 0); line(cx, cy, k, 2 * T, 0, E, 0); line(cx, cy, k, 0, -E, 0, -2 * T);
      [400, 600, 800, 1000, 1200, 1500].forEach((D) => { const y = mark(D); line(cx, cy, k, -1.5 * T, y, 1.5 * T, y); label(cx, cy, k, 3.4 * T, y, String(D / 100), 9); });
      line(cx, cy, k, 0, 2 * T, 0, mark(1500));
      for (let i = 5; i <= 30; i += 5) { line(cx, cy, k, i * T, -1.4 * T, i * T, 1.4 * T); line(cx, cy, k, -i * T, -1.4 * T, -i * T, 1.4 * T); }
      o.fillStyle = 'rgba(255,70,40,.9)'; o.beginPath(); o.arc(cx, cy, 1.5 * OVD, 0, TAU); o.fill();
    }
    o.restore();
    if (VIS.mode === 'thermal') { o.fillStyle = 'rgba(255,255,255,.85)'; o.font = '600 ' + 11 * OVD + 'px monospace'; o.textAlign = 'left'; o.fillText('ТПВ  БЕЛ.-ГОРЯЧ.', cx - R * 0.62, cy - R * 0.78); o.textAlign = 'center'; }
  }
  // табло: оружие и патроны (без оптики — на панели оружия)
  if (scope) {
  const tx = rf.name + '   ' + (reloadT > 0 ? 'ПЕРЕЗАРЯДКА' : st.ammo + '/' + rf.mag + (st.mags != null ? ' · ' + st.mags : '')) + (scope ? '   ' + sc.name : '');
  o.font = '600 ' + 11 * OVD + 'px monospace'; const tw = o.measureText(tx).width + 22 * OVD, ty = H - 18 * OVD;
  o.fillStyle = 'rgba(6,10,6,.6)'; o.beginPath(); rrPath(cx - tw / 2, ty - 10 * OVD, tw, 20 * OVD, 10 * OVD); o.fill();
  o.fillStyle = reloadT > 0 ? 'rgba(255,140,90,.97)' : 'rgba(170,255,150,.97)'; o.fillText(tx, cx, ty);
  }
  o.restore();
}
// блик солнца: при взгляде на солнце — ореол и «зайчики» по линии через центр; в оптике — сильнее (в пределах линзы)
const _sg = new V3();
function sunGlare() {
  const w = WEATHER[S.weather] || {}; if (w.night || BCAM.b || !started || VIS.mode !== 'off' || SUN_DIR.y < 0.03) return;
  const fw = _sg.set(0, 0, -1).applyQuaternion(camera.quaternion); const ca = fw.dot(SUN_DIR); if (ca < 0.55) return;
  _sg.copy(camera.position).addScaledVector(SUN_DIR, 1000).project(camera); if (_sg.z > 1) return;
  const W = ov.width, H = ov.height, sx = (_sg.x + 1) / 2 * W, sy = (1 - _sg.y) / 2 * H;
  const lens = AIM.mode === 'scope' && !curScope().iron && curScope().ret !== 'holo' && !curRifle().veh;
  const off = Math.hypot(sx - W / 2, sy - H / 2) / Math.max(W, H);
  let I = w.sun * (1 - (w.clouds || 0) * 0.6) * (w.rain ? 0.2 : 1) * clamp((ca - 0.55) / 0.45, 0, 1) * clamp(1.25 - off, 0, 1);
  if (lens) I *= 1.6; if (I < 0.03) return;
  const warm = w.sd ? '255,196,140' : '255,246,226';
  o.save();
  if (lens) { o.beginPath(); o.arc(W / 2, H / 2, Math.min(W, H) * 0.47, 0, TAU); o.clip(); }
  o.globalCompositeOperation = 'lighter';
  const R = H * (lens ? 0.55 : 0.38);
  let g = o.createRadialGradient(sx, sy, 0, sx, sy, R); g.addColorStop(0, 'rgba(' + warm + ',' + Math.min(0.85, 0.6 * I).toFixed(3) + ')'); g.addColorStop(0.25, 'rgba(' + warm + ',' + (0.18 * I).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + warm + ',0)');
  o.fillStyle = g; o.fillRect(sx - R, sy - R, R * 2, R * 2);
  o.fillStyle = 'rgba(' + warm + ',' + (0.07 * I).toFixed(3) + ')'; o.fillRect(0, 0, W, H);   // засветка — снижение контраста
  const dx = W / 2 - sx, dy = H / 2 - sy;
  [[0.55, 0.05, '160,220,255'], [1.25, 0.09, '255,190,120'], [1.7, 0.035, '170,255,190'], [2.2, 0.14, '140,170,255']].forEach(([t, r, c]) => {
    const x = sx + dx * t, y = sy + dy * t, rr = H * r * (lens ? 1.4 : 1);
    const gg = o.createRadialGradient(x, y, rr * 0.4, x, y, rr); gg.addColorStop(0, 'rgba(' + c + ',' + (0.09 * I).toFixed(3) + ')'); gg.addColorStop(1, 'rgba(' + c + ',0)');
    o.fillStyle = gg; o.beginPath(); o.arc(x, y, rr, 0, TAU); o.fill();
  });
  o.restore();
}
function drawOverlay() {
  const W = ov.width, H = ov.height;
  o.clearRect(0, 0, W, H);
  const k = mrPx();
  const isc = curScope();
  const v3 = vm3d();
  if (curRifle().veh && !BCAM.b) drawVehSight(W, H, k, isc);
  else if (AIM.mode === 'scope' && isc.iron && isc.dot) { if (v3) drawDot(W, H); else drawCollimator(W, H); }
  else if (AIM.mode === 'scope' && isc.iron && !v3) drawIronSights(W, H);
  if (curRifle().veh && !BCAM.b) { /* прицел техники уже нарисован */ }
  else if (AIM.mode === 'scope' && isc.iron) {
    // открытый прицел: только лёгкое затемнение краёв
    const vg = o.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,' + ((isc.dot ? 0.18 : 0.3) * AIM.blend).toFixed(3) + ')'); o.fillStyle = vg; o.fillRect(0, 0, W, H);
    const st = curTur(); o.textAlign = 'center'; o.font = '600 ' + 11 * OVD + 'px monospace';
    { const tx = (isc.dot ? '' : 'ПРИЦЕЛ ' + st.drum + ' (' + st.drum * 100 + ' м)   ') + (reloadT > 0 ? 'перезарядка' : st.ammo + '/' + curRifle().mag + (st.mags != null ? ' · ' + st.mags : '')), tw = o.measureText(tx).width + 20 * OVD, ty = H - 20 * OVD; o.fillStyle = 'rgba(8,10,6,.5)'; o.beginPath(); rrPath(W / 2 - tw / 2, ty - 10 * OVD, tw, 20 * OVD, 10 * OVD); o.fill(); o.fillStyle = 'rgba(242,169,59,.95)'; o.textBaseline = 'middle'; o.fillText(tx, W / 2, ty); }
  } else if (AIM.mode === 'scope' && isc.ret === 'holo') {
    drawHolo(W, H, k);
  } else if (AIM.mode === 'scope') {
    const R = Math.min(W, H) * 0.47;
    const cx = W / 2 + REC.k * 900 * OVD * 0, cy = H / 2 - REC.k * 2200 * OVD * 0.3;
    o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'destination-out'; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill(); o.globalCompositeOperation = 'source-over';
    const vg = o.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.85)'); o.fillStyle = vg; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill();
    // обод окуляра, блик и лёгкий оттенок линзы
    { const rimW = R * 0.07, rg = o.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      rg.addColorStop(0, '#41454b'); rg.addColorStop(0.5, '#141518'); rg.addColorStop(1, '#2d3035');
      o.strokeStyle = rg; o.lineWidth = rimW; o.beginPath(); o.arc(cx, cy, R + rimW / 2 - 1, 0, TAU); o.stroke();
      o.strokeStyle = 'rgba(175,185,200,.38)'; o.lineWidth = 1.5 * OVD; o.beginPath(); o.arc(cx, cy, R - 1, 0, TAU); o.stroke();
      const gl = o.createRadialGradient(cx - R * 0.45, cy - R * 0.5, 1, cx - R * 0.45, cy - R * 0.5, R * 0.55); gl.addColorStop(0, 'rgba(255,255,255,.11)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
      o.fillStyle = gl; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill();
      o.fillStyle = 'rgba(120,170,210,.035)'; o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.fill(); }
    o.save(); o.beginPath(); o.arc(cx, cy, R, 0, TAU); o.clip();
    if (isc.ret === 'pgo') drawPGO(W / 2, H / 2, k); else drawReticle(isc.ret, W / 2, H / 2, k, R);
    o.restore();
    // подписи под окуляром
    const sc = curScope(), st = curTur();
    o.textAlign = 'center'; o.font = '600 ' + 12 * OVD + 'px monospace';
    const ev = sc.rocket ? 'ПГО-7' : sc.unit === 'thou' ? 'ПРИЦЕЛ ' + st.drum : '▲' + fmt(st.e * sc.click, sc.unit === 'moa' ? 2 : 1);
    const am = reloadT > 0 ? 'перезарядка' : st.ammo + '/' + curRifle().mag + (st.mags != null ? ' · ' + st.mags : '');
    const tx = am + '   ' + AIM.zoom.toFixed(1).replace('.0', '') + '×   ' + ev + (sc.maxW ? '   ◀▶' + fmt(st.w * sc.click, 1) + ' ' + UNAME[sc.unit] : '');
    { const tw = o.measureText(tx).width + 22 * OVD, ty = cy + R * 0.88; o.fillStyle = 'rgba(8,10,6,.6)'; o.beginPath(); rrPath(W / 2 - tw / 2, ty - 11 * OVD, tw, 22 * OVD, 11 * OVD); o.fill(); o.fillStyle = 'rgba(242,169,59,.97)'; o.textBaseline = 'middle'; o.fillText(tx, W / 2, ty); }
  } else if (AIM.mode === 'bino') {
    const R = Math.min(W * 0.3, H * 0.47), dx = R * 0.62, cx = W / 2, cy = H / 2;
    o.fillStyle = '#000'; o.fillRect(0, 0, W, H);
    o.globalCompositeOperation = 'destination-out'; [-dx, dx].forEach((ox) => { o.beginPath(); o.arc(cx + ox, cy, R, 0, TAU); o.fill(); }); o.globalCompositeOperation = 'source-over';
    o.save(); o.beginPath(); o.arc(cx - dx, cy, R, 0, TAU); o.clip(); o.beginPath(); o.rect(0, 0, W, H); o.arc(cx + dx, cy, R, 0, TAU, true); o.clip(); { const vg = o.createRadialGradient(cx - dx, cy, R * 0.8, cx - dx, cy, R); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.8)'); o.fillStyle = vg; o.fillRect(0, 0, W, H); } o.restore();
    o.save(); o.beginPath(); o.arc(cx + dx, cy, R, 0, TAU); o.clip(); o.beginPath(); o.rect(0, 0, W, H); o.arc(cx - dx, cy, R, 0, TAU, true); o.clip(); { const vg = o.createRadialGradient(cx + dx, cy, R * 0.8, cx + dx, cy, R); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.8)'); o.fillStyle = vg; o.fillRect(0, 0, W, H); } o.restore();
    // угломерная сетка бинокля (мрад)
    o.strokeStyle = 'rgba(10,10,10,.85)'; o.fillStyle = 'rgba(10,10,10,.85)'; o.lineWidth = 1.1 * OVD; o.textAlign = 'center'; o.textBaseline = 'middle';
    for (let i = -40; i <= 40; i += 5) { const s = i % 10 === 0 ? 1.6 : 0.8; line(cx, cy, k, i, -s, i, s); if (i && i % 20 === 0) label(cx, cy, k, i, -3.2, String(Math.abs(i)), 10); }
    for (let i = 5; i <= 20; i += 5) line(cx, cy, k, -0.8, i, 0.8, i);
    line(cx, cy, k, 0, -2.5, 0, 20);
    o.strokeStyle = 'rgba(255,60,40,.9)'; o.lineWidth = 1.4 * OVD; o.strokeRect(cx - 7 * OVD, cy - 7 * OVD, 14 * OVD, 14 * OVD);
    // табло дальномера
    o.textAlign = 'center'; o.fillStyle = 'rgba(255,72,48,.95)'; o.font = '600 ' + 18 * OVD + 'px monospace';
    const ty = cy + R * 0.7;
    if (LRF.t > 0) {
      o.fillText(LRF.d ? Math.round(LRF.d) + ' м' : '----', cx, ty);
      o.font = 11 * OVD + 'px monospace';
      o.fillText('угол ' + (LRF.ang >= 0 ? '+' : '') + LRF.ang.toFixed(1) + '°', cx, ty + 18 * OVD);
    } else { o.font = 11 * OVD + 'px monospace'; o.fillText('ЛАЗЕР — кнопка огня / F', cx, ty); }
    o.font = 11 * OVD + 'px monospace'; o.fillStyle = 'rgba(242,169,59,.95)';
    o.fillText(AIM.binoZoom + '×', cx, cy - R * 0.82);
    // мишень под перекрестием: её пробоины
    const T = HOOK.battle ? null : binoTarget();
    if (T) {
      const pts = T.kind === 'ring' ? T.hits.reduce((s, h) => s + h.score, 0) : T.hits.length * 5;
      const last = T.hits.length ? T.hits[T.hits.length - 1] : null;
      const txt = (T.kind === 'ring' ? 'Мишень' : 'Гонг') + (S.mode === 'train' ? ' ' + T.D + ' м' : '') + ' · пробоин ' + T.hits.length + ' · очков ' + pts + (last && T.kind === 'ring' ? ' · последняя ' + (last.score || 'щит') : '');
      o.fillStyle = 'rgba(14,18,11,.7)'; const tw = o.measureText(txt).width + 20 * OVD;
      o.fillRect(cx - tw / 2, cy + R * 0.32 - 12 * OVD, tw, 24 * OVD);
      o.fillStyle = '#ecf0dc'; o.fillText(txt, cx, cy + R * 0.32);
    }
  } else if (!BCAM.b) {
    o.fillStyle = 'rgba(255,255,255,.85)'; o.beginPath(); o.arc(W / 2, H / 2, 2 * OVD, 0, TAU); o.fill();
    o.strokeStyle = 'rgba(0,0,0,.5)'; o.lineWidth = 1 * OVD; o.stroke();
  }
  if (HM.t > 0) {
    const a = Math.min(1, HM.t * 3), r1 = 7 * OVD, r2 = 15 * OVD, cx = W / 2, cy = H / 2;
    o.strokeStyle = HM.kind === 'kill' ? 'rgba(255,70,50,' + a + ')' : HM.kind === 'ric' ? 'rgba(255,210,90,' + a + ')' : 'rgba(255,255,255,' + a + ')';
    o.lineWidth = (HM.kind === 'kill' ? 3 : 2) * OVD;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => { o.beginPath(); o.moveTo(cx + sx * r1, cy + sy * r1); o.lineTo(cx + sx * r2, cy + sy * r2); o.stroke(); });
  }
  if (SUP.v > 0.05 && AIM.mode !== 'scope') {
    const a = Math.min(0.55, SUP.v * 0.38), vg = o.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (0.42 - Math.min(0.2, SUP.v * 0.12)), W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,6,4,' + a.toFixed(3) + ')'); o.fillStyle = vg; o.fillRect(0, 0, W, H);
  }
  if (HOOK.drawOverlay) HOOK.drawOverlay(o, W, H, OVD);
}
let binoCache = { t: 0, T: null };
function binoTarget() {
  if (simT - binoCache.t < 0.15) return binoCache.T;
  binoCache.t = simT;
  const dir = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  ray.set(camera.position, dir); ray.far = 4000;
  let T = null;
  const h = ray.intersectObjects(targetMeshes, false);
  if (h.length) T = h[0].object.userData.T;
  else { const a = aimedTarget(camera.position, dir); if (a) { _tmp2.subVectors(a.c, camera.position).normalize(); if (Math.acos(clamp(_tmp2.dot(dir), -1, 1)) < 0.004) T = a; } }
  binoCache.T = T;
  return T;
}

/* ---------------- таблица поправок ---------------- */
function openCard() {
  const rf = curRifle(), sc = curScope(), u = UNIT[sc.unit], un = UNAME[sc.unit];
  const mv = mvNow(rf), z0 = zeroAngle(rf);
  const base = simFlat(rf, z0, 0, COND.rho, COND.snd, mv, 1500, 50);
  const wind = simFlat(rf, z0, 1, COND.rho, COND.snd, mv, 1500, 50);
  const d = sc.unit === 'moa' ? 1 : 2;
  let html = '<thead><tr><th>Дальн., м</th><th>Верт., ' + un + '</th><th>' + (sc.unit === 'thou' ? 'Прицел' : 'Щелчков') + '</th><th>Снижение, см</th><th>Ветер 1 м/с, ' + un + '</th><th>Деривация, ' + un + '</th><th>Время, с</th><th>Скорость, м/с</th><th>Энергия, Дж</th></tr></thead><tbody>';
  base.forEach((r, i) => {
    if (r.D % 100) return;
    const elev = Math.atan(-(r.y - rf.sh) / r.D);
    const wd = wind[i] ? wind[i].z / r.D : 0;
    const sd = spinDrift(rf, r.t) / r.D;
    const clicks = sc.unit === 'thou' ? (r.D <= 1000 ? String(r.D / 100) : '10+') : String(Math.round(elev / u / sc.click));
    html += '<tr><td>' + r.D + '</td><td>' + (elev / u).toFixed(d) + '</td><td>' + clicks + '</td><td>' + ((r.y - rf.sh) * 100).toFixed(0) + '</td><td>' + (wd / u).toFixed(d) + '</td><td>' + (sd / u).toFixed(d) + '</td><td>' + r.t.toFixed(2) + '</td><td>' + Math.round(r.v) + '</td><td>' + Math.round(0.5 * rf.g / 1000 * r.v * r.v) + '</td></tr>';
  });
  $('cardTable').innerHTML = html + '</tbody>';
  $('cardTitle').textContent = 'Таблица поправок · ' + rf.name;
  $('cardSub').textContent = rf.cal + ' · пристрелка 100 м · ' + sc.name + ' · условия сейчас: ' + COND.t + '°C, ' + COND.p + ' мм рт. ст., ' + COND.h + '%, ρ=' + COND.rho.toFixed(3) + ', V0=' + Math.round(mv) + ' м/с. Ветер: боковой 1 м/с слева направо (умножайте на скорость ветра). Деривация уводит вправо.';
  $('card').hidden = false;
}

/* ---------------- меню ---------------- */
function chips(el, items, cur, onPick) {
  el.innerHTML = '';
  items.forEach(([id, label]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (id === cur ? ' on' : ''); b.textContent = label;
    b.addEventListener('click', () => { onPick(id); });
    el.appendChild(b);
  });
}
function renderMenu() {
  const g = $('mRifles'); g.innerHTML = '';
  RIFLES.forEach((r, i) => {
    if (r.mounted) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rc' + (i === S.rifle ? ' on' : '');
    const kind = r.org === 'BOT' ? 'робот' : r.semiOnly ? (r.pellets ? 'дробовик' : 'пистолет') : r.gl ? 'подствольник' : r.type === 'auto' ? (r.id === 'pkm' ? 'пулемёт' : 'автомат') : r.type === 'rocket' ? 'гранатомёт' : 'снайперская';
    const desc = r.org === 'BOT' ? (r.type === 'rocket' ? '4 ракеты в пакете · до 500 м<br>цифровой прицел с вычислителем' : r.type === 'sniper' ? 'V0 ' + r.mv + ' м/с · полуавтомат<br>цифровой прицел' : 'V0 ' + r.mv + ' м/с · ' + r.rpm + ' выстр/мин<br>цифровой прицел с вычислителем') :
      r.type === 'rocket' ? 'V0 117 → 295 м/с · до 500 м<br>ПГО-7, кумулятивная граната' :
      r.type === 'auto' ? 'V0 ' + r.mv + ' м/с · ' + r.rpm + ' выстр/мин<br>открытый прицел (мушка) · ' + r.mag + ' патр.' :
      'V0 ' + r.mv + ' м/с · БК G7 ' + r.bc.toFixed(3) + '<br>' + (r.semi ? 'самозарядная' : 'продольно-скользящий затвор') + ' · ' + r.mag + ' патр.';
    b.innerHTML = '<div class="t"><span class="n">' + r.name + '</span><span class="o ' + (r.org === 'RU' ? 'ru' : r.org === 'BOT' ? 'bot' : 'nato') + '">' + kind + '</span></div>' +
      '<div class="c">' + r.cal + '</div>' +
      '<div class="d">' + desc + '</div>';
    b.addEventListener('click', () => { S.rifle = i; save(); renderMenu(); });
    g.appendChild(b);
  });
  const rf = curRifle();
  if (rf.type === 'sniper') chips($('mScopes'), Object.values(SCOPES).filter((s) => !s.iron && !s.rocket).map((s) => [s.id, s.name]).concat([['iron_sn', 'Открытый прицел (мушка)']]), scopeOf(rf).id, (id) => { S.scopes[rf.id] = id; const st = TUR[rf.id]; st.e = 0; st.w = 0; st.drum = 1; st.zoom = null; save(); renderMenu(); });
  else if (rf.type === 'auto' && rf.org !== 'BOT') chips($('mScopes'), [[rf.scope, SCOPES[rf.scope].name + ' (штатный)']].concat(AUTO_SC.map((k) => [k, SCOPES[k].name + (k === 'pso' ? ' 4×' : '')])), scopeOf(rf).id, (id) => { S.scopes[rf.id] = id === rf.scope ? null : id; save(); renderMenu(); });
  else chips($('mScopes'), [[scopeOf(rf).id, scopeOf(rf).name + ' — штатный']], scopeOf(rf).id, () => {});
  showTile();
  if (!ROBOTS_ON) { S.foe = 'man'; $('mFoe').hidden = true; if ($('mFoe').previousElementSibling) $('mFoe').previousElementSibling.hidden = true; }
  else chips($('mFoe'), [['bot', 'Люди против роботов'], ['man', 'Люди против людей']], S.foe || 'bot', (id) => { S.foe = id; save(); renderMenu(); });
  const pvp = S.foe === 'man';
  chips($('mSide'), pvp ? [['h', 'Играть за зелёных'], ['r', 'Играть за серых']] : [['h', 'Играть за людей'], ['r', 'Играть за роботов']], S.side, (id) => { S.side = id; save(); renderMenu(); });
  if ($('mMap')) { $('mMap').hidden = S.scen !== 'wall'; if (HOOK.wmaps) chips($('mMap'), Object.entries(HOOK.wmaps).filter(([k, v]) => !v.hidden).map(([k, v]) => [k, 'Карта: ' + v.name]), S.map || 'field', (id) => { S.map = id; save(); renderMenu(); }); }
  chips($('mScen'), [['def', pvp ? 'Зелёные обороняют высоту' : 'Люди обороняют высоту'], ['att', pvp ? 'Зелёные штурмуют (десант за 500 м)' : 'Люди штурмуют (десант за 500 м)'], ['wall', 'Стенка на стенку (поле)'], ['points', 'Война за точки (А–Е)']], S.scen || 'def', (id) => { S.scen = id; save(); renderMenu(); });
  const roles = S.side === 'r' && S.foe !== 'man' ? [['assault', 'Штурмовик'], ['heavy', 'Тяжёлый пулемётчик'], ['rocket', 'Ракетчик'], ['scout', 'Разведчик-снайпер']] : [['rifle', 'Стрелок'], ['mg', 'Пулемётчик'], ['sniper', 'Снайпер'], ['rpg', 'Гранатомётчик'], ['medic', 'Санитар'], ['mortar', 'Миномётчик'], ['ags', 'Расчёт АГС-17'], ['ptrk', 'Расчёт ПТРК'], ['driver', 'Мехвод'], ['lead', 'Командир тройки'], ['captain', 'Капитан взвода']];
  if (!roles.some((r) => r[0] === S.role)) S.role = roles[0][0];
  chips($('mRole'), roles, S.role, (id) => { S.role = id; save(); renderMenu(); });
  $('mRoleNote').textContent = HOOK.roleInfo ? HOOK.roleInfo(S.side, S.role) : '';
  $('mNH').value = S.nH || 18; $('mNR').value = S.nR || 6;

  if ($('mNH').previousSibling) $('mNH').previousSibling.textContent = pvp ? 'Зелёных ' : 'Людей '; if ($('mNR').previousSibling) $('mNR').previousSibling.textContent = pvp ? 'Серых ' : 'Роботов ';
  $('gmodeNote').textContent = 'Большой бой на всей карте. Высота 112 с траншеями, «Корды» и миномёты; за ней лагерь с укрытием, оружейкой и медпунктом, дальше деревня — опорный пункт для отхода. Слева мельница (снайперская позиция), справа густая посадка. Потеря высоты — не конец: отходите в деревню мелкими группами, раненых несите в медпункты. Выберите сценарий, сторону, численность (до 100) и роль.';
  $('bRestart').hidden = !(started && S.gmode === 'battle');
  chips($('mWeather'), Object.entries(WEATHER).map(([k, w]) => [k, w.name + ' ' + (w.t > 0 ? '+' : '') + w.t + '°']), S.weather, (id) => { S.weather = id; save(); applyConditions(); applyWeatherVisuals(); renderMenu(); });
  chips($('mWind'), Object.entries(WINDS).map(([k, w]) => [k, w.name]), S.wind, (id) => { S.wind = id; save(); newWind(); renderMenu(); });
  chips($('mMode'), [['train', 'Тренировка'], ['real', 'Реализм']], S.mode, (id) => { S.mode = id; save(); applyMode(); renderMenu(); });
  $('modeNote').textContent = S.mode === 'train'
    ? 'Показываются скорость ветра, таблички дистанций и разбор каждого выстрела с нужной поправкой.'
    : 'Ветер читайте по флажкам и траве, дистанцию — дальномером, попадания ищите в бинокль.';
  chips($('mQual'), Object.entries(QUALITY).map(([k, q]) => [k, q.name]), S.quality, (id) => { if (id === S.quality) return; S.quality = id; save(); location.reload(); });
  $('bVision').hidden = false;
  const OPT = [['tracers', 'Трассеры'], ['bcam', 'Камера пули'], ['sound', 'Звук'], ['vibro', 'Вибро'], ['assist', 'Помощник прицеливания'], ['labels', 'Подписи кнопок'], ['shake', 'Тряска камеры'], ['dynres', 'Авто-разрешение'], ['sharp', 'Повышение резкости'], ['fxaa', 'Сглаживание FXAA'], ['cap30', 'Экономия: 30 к/с'], ['fps', 'Показывать FPS'], ['gyroInv', 'Инверсия гироскопа'], ['mortars', 'Миномёты и артобстрел ИИ'], ['daynight', 'Смена дня и ночи в бою'], ['aiVeh', 'Техника ИИ в обычном бою']];
  chips($('mOpts'), OPT.map(([k, n]) => [k, n + ' ' + (S[k] !== false && S[k] ? 'вкл' : 'выкл')]), null, (id) => { S[id] = !(S[id] !== false && S[id]); save(); applyUiPrefs(); renderMenu(); });
  $('mOpts').querySelectorAll('.chip').forEach((c, i) => c.classList.toggle('on', !!(S[OPT[i][0]] !== false && S[OPT[i][0]])));
  chips($('mGyro'), [['off', 'Гироскоп выкл'], ['scope', 'Гироскоп в прицеле'], ['always', 'Гироскоп всегда']], S.gyro || 'off', (id) => { S.gyro = id; save(); renderMenu(); });
  [['mSensS', 'sensS', 2], ['mGyroS', 'gyroS', 2], ['mVol', 'vol', 2], ['mVoc', 'voc', 2], ['mFov', 'fov', 0], ['mDmgE', 'dmgE', 0], ['mDmgF', 'dmgF', 0]].forEach(([el, k, d]) => { $(el).value = S[k]; $(el + 'V').textContent = (+S[k]).toFixed(d); });
  { const bat = curTile() !== 'range';
    $('secScopesH').textContent = bat ? 'Прицел на автомат' : 'Прицел'; $('mArW').hidden = !bat || curTile() === 'match'; if (bat) menuAR();
    if (bat) { const cur = S.scopes.ak || 'iron'; chips($('mScopes'), [['iron', 'Мушка (открытый)']].concat(AUTO_SC.map((k) => [k, SCOPES[k].name])), cur, (id) => { OPT_CAN.forEach((w) => { S.scopes[w] = id === 'iron' ? null : id; }); save(); renderMenu(); }); } }
  $('mSens').value = S.sens; $('mSensV').textContent = (+S.sens).toFixed(2);
}
['mNH', 'mNR'].forEach((id) => $(id).addEventListener('change', (e) => { const v = Math.max(1, Math.min(100, Math.round(+e.target.value || 1))); e.target.value = v; S[id === 'mNH' ? 'nH' : 'nR'] = v; save(); }));
$('mSens').addEventListener('input', (e) => { S.sens = +e.target.value; $('mSensV').textContent = S.sens.toFixed(2); save(); });
[['mSensS', 'sensS', 2], ['mGyroS', 'gyroS', 2], ['mVol', 'vol', 2], ['mVoc', 'voc', 2], ['mFov', 'fov', 0], ['mDmgE', 'dmgE', 0], ['mDmgF', 'dmgF', 0]].forEach(([el, k, d]) => $(el).addEventListener('input', (e) => { S[k] = +e.target.value; $(el + 'V').textContent = S[k].toFixed(d); save(); if (k === 'vol' && MASTER) MASTER.gain.value = S.vol * 1.35; }));
function applyUiPrefs() { document.body.classList.toggle('nolabels', S.labels === false); }
applyUiPrefs();
function applyMode() { signs.forEach((s) => { s.visible = S.mode === 'train' && !HOOK.battle; }); if (S.mode !== 'train') $('toast').classList.remove('show'); }
// плитки режимов: каждая открывает свою панель; общие блоки (прицел, погода) переезжают в открытую панель
const TILES = { ops: 'pOps', adv: 'pAdv', match: 'pMatch', camp: 'pCamp', custom: 'pCustom', range: 'pRange', set: 'pSet' };
function curTile() { return TILES[S.mtile] ? S.mtile : 'adv'; }
function showTile() {
  const t = curTile();
  document.querySelectorAll('#mTiles .mtile').forEach((b) => b.classList.toggle('on', b.dataset.p === t));
  for (const k in TILES) { const e = $(TILES[k]); if (e) e.hidden = k !== t; }
  const slot = document.querySelector('.pslot[data-slot="' + t + '"]'), home = $('shared');
  [$('secScopes'), $('secWx')].forEach((e) => { if (e) (slot || home).appendChild(e); });
}
document.querySelectorAll('#mTiles .mtile').forEach((b) => b.addEventListener('click', () => { S.mtile = b.dataset.p; save(); renderMenu(); if (window.MATCHUI) window.MATCHUI.render(); if (window.OPSUI) window.OPSUI.render(); $('menu').scrollTop = 0; }));
function openMenu() {
  fireHeld = false;
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ }
  renderMenu(); $('menu').hidden = false; $('hud').classList.add('off');
  $('bStart').hidden = !(started && !(HOOK.battle && HOOK.over) && (S.gmode === 'battle') === !!HOOK.battle);
}
// запуск «своего боя» и полигона из их панелей (карта другая — перезагрузка)
function opsOff() { S.ops = null; if (S.opsWx) { if (WEATHER[S.opsWx]) { S.weather = S.opsWx; applyConditions(); applyWeatherVisuals(); } S.opsWx = null; } }   // после спецоперации вернуть погоду игрока
function launchMode(gm) {
  S.mplay = false; S.campaign = null; S.gmode = gm; opsOff(); save();
  if (MAPM !== gm) { S.autostart = true; save(); location.reload(); return; }
  startGame(true);
}
let started = false;
function setRangeVisible(v) { targets.forEach((T) => { T.g.visible = v; }); signs.forEach((sg) => { sg.visible = v && S.mode === 'train'; }); }
function startGame(fresh) {
  audioInit();
  $('menu').hidden = true; $('hud').classList.remove('off');
  started = true;
  if (S.gmode === 'battle') { if (HOOK.startBattle && (fresh === true || !HOOK.battle || HOOK.over)) HOOK.startBattle(); }
  else { if (HOOK.battle && HOOK.stopBattle) HOOK.stopBattle(); setRangeVisible(true); }
  showRifleModel(); updateWeaponUI(); setAim('hip'); updateStats();
  if (IS_TOUCH) {
    try { const el = document.documentElement; const r = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : null; if (r && r.then) r.then(() => { try { const s = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (s && s.catch) s.catch(() => {}); } catch (e) { /* ignore */ } }).catch(() => {}); } catch (e) { /* ignore */ }
  }
}
$('bStart').addEventListener('click', () => startGame(false));
$('bRestart').addEventListener('click', () => startGame(true));
$('bCustomGo').addEventListener('click', () => launchMode('battle'));
$('bRangeGo').addEventListener('click', () => launchMode('range'));
window.__back = () => { if (!$('card').hidden) $('card').hidden = true; else if ($('menu').hidden) openMenu(); else if (started) startGame(false); };
$('bResetT').addEventListener('click', () => { targets.forEach((T) => { T.hits = []; T.score = 0; if (T.kind === 'ring') paintRing(T); else paintSteel(T); }); STATS.shots = STATS.hits = STATS.points = 0; updateStats(); });
$('bNewWind').addEventListener('click', () => { newWind(); applyConditions(); });
$('bHud').addEventListener('click', () => { if (window.HUD) { $('menu').hidden = true; $('hud').classList.remove('off'); window.HUD.edit(() => openMenu()); } });
$('bFull').addEventListener('click', () => { try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {}); else if (document.exitFullscreen) document.exitFullscreen(); } catch (e) { /* ignore */ } });
$('joy').hidden = !IS_TOUCH; $('bFireL').hidden = !IS_TOUCH;

/* ---------------- главный цикл ---------------- */
let lastT = performance.now();
const FPSC = { n: 0, t: 0, el: null, upd: 0, ren: 0, all: 0 };
// камера в технике: от третьего лица за рулём, у пулемёта — на месте стрелка
let VEHTP = false;
function vehCamApply(dt) {
  const m = HOOK.vehCam ? HOOK.vehCam(camera, dt) : '';
  if (m === 'tp') { rifleHolder.visible = false; VEHTP = true; } else if (VEHTP) { VEHTP = false; rifleHolder.visible = AIM.mode === 'hip' && !curRifle().veh; }
}
function loop(now) {
  requestAnimationFrame(loop);
  if (S.cap30 && now - lastT < 30) return;
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
  applyGyro();
  if (S.fps) { FPSC.n++; FPSC.t += dt; if (FPSC.t > 0.5) { if (!FPSC.el) { FPSC.el = document.createElement('div'); FPSC.el.id = 'fpsBox'; document.body.appendChild(FPSC.el); } FPSC.el.hidden = false; const pf = HOOK.prof; FPSC.el.textContent = Math.round(FPSC.n / FPSC.t) + ' к/с · ' + Math.round(DR.pr * 100) / 100 + 'x · ИИ ' + (pf ? pf.ai.toFixed(1) : '-') + ' · логика ' + FPSC.upd.toFixed(1) + ' · рендер ' + FPSC.ren.toFixed(1) + ' · всего ' + FPSC.all.toFixed(1) + ' мс' + (pf && pf.n ? ' · бойцов ' + pf.n : ''); FPSC.n = 0; FPSC.t = 0; } } else if (FPSC.el) FPSC.el.hidden = true;
  const _t0 = performance.now();
  const ts = BCAM.b ? 0.3 : 1, sdt = dt * ts;
  simT += sdt;
  sndBudget = Math.max(0, sndBudget - dt * 14);
  if (started && $('menu').hidden) updatePlayer(dt);
  { const rb = curRifle(); if (rb.burst && !curTur().one && !fireHeld) { if (BURST.n > 0 && BURST.n < rb.burst && curTur().ammo > 0 && !HOOK.dead && $('menu').hidden) { const n = BURST.n; if (cycleT <= 0) { fireHeld = true; fire(); fireHeld = false; if (BURST.n === n) BURST.n = 0; } } else BURST.n = 0; } }
  if (P.fireQ > 0) { P.fireQ -= dt; if (!P.sprint && VM.spr <= 0.4) { P.fireQ = 0; if (started && $('menu').hidden) fire(); } }
  if (fireHeld && curRifle().type === 'auto' && !curRifle().semiOnly && !curTur().one && started && $('menu').hidden) fire();
  if (HM.t > 0) HM.t -= dt;
  if (DN.on && started) dnTick(sdt);
  if (HOOK.update) HOOK.update(dt, sdt);
  updateSway(dt);
  applyCamera(dt);
  vehCamApply(dt);
  updateLaserBeam();
  updateSuppression(dt); updateCasings(dt); updateBarrelSmoke(dt); updateIR();
  updateBullets(sdt);
  updateEffects(sdt);
  updateEnv(dt);
  if (started) updateHUD(dt);
  let cam = camera;
  if (BCAM.b) {
    const b = BCAM.b;
    const vd = b.alive ? b.v.clone().normalize() : b.aimDir;
    camB.position.copy(b.cur).addScaledVector(vd, -1.6).add(new V3(0.25, 0.25, 0));
    camB.lookAt(b.cur);
    bulletMesh.visible = b.alive; bulletMesh.position.copy(b.cur); bulletMesh.lookAt(b.cur.clone().add(vd));
    cam = camB; rifleHolder.visible = false;
    if (!b.alive) { BCAM.hold -= dt; if (BCAM.hold <= 0) { BCAM.b = null; bulletMesh.visible = false; rifleHolder.visible = AIM.mode === 'hip'; } }
  }
  DR.frame++;
  if (Q.sh) renderer.shadowMap.needsUpdate = Q.sh > 1024 || DR.frame % 2 === 0;
  syncPS(cam);
  const _tr = performance.now();
  renderScene(cam);
  drawOverlay();
  sunGlare();
  if (S.fps) { const _te = performance.now(); FPSC.upd = FPSC.upd * 0.9 + (_tr - _t0) * 0.1; FPSC.ren = FPSC.ren * 0.9 + (_te - _tr) * 0.1; FPSC.all = FPSC.all * 0.9 + (_te - _t0) * 0.1; }
  // динамическое разрешение: держим плавность
  const aimed = AIM.mode !== 'hip';
  if (aimed && DR.pr < DR.base) { DR.pr = DR.base; setRes(DR.pr); DR.acc = 0; DR.n = 0; DR.t = 0; }
  if (S.dynres !== false && started && !aimed) {
    DR.acc += dt; DR.n++; DR.t += dt;
    if (DR.t > 1.5) {
      const avg = DR.acc / DR.n; DR.acc = 0; DR.n = 0; DR.t = 0;
      let pr = DR.pr;
      if (avg > 1 / 27) pr = Math.max(DR.min, pr * 0.88); else if (avg < 1 / 45 && performance.now() > (DR.hold || 0)) pr = Math.min(DR.base, pr * 1.06);
      if (Math.abs(pr - DR.pr) > 0.02) { if (pr < DR.pr) DR.hold = performance.now() + 9000; DR.pr = pr; setRes(pr); }   // смена разрешения — сама по себе рывок: снизили — не дёргаем обратно 9 с
    }
  }
}

// кадр: мир (слой 0) → оружие в руках (слой 1, своя глубина) → повышение резкости на экран
function renderScene(cam) {
  if (DR.frame % 90 === 1) scene.traverse((q) => { if (q.isLight) q.layers.enable(VML); });
  rifleHolder.traverse((q) => q.layers.set(VML));
  POST.on = S.sharp !== false || !!S.fxaa; POST.mat.uniforms.aa.value = S.fxaa ? 1 : 0; POST.mat.uniforms.k.value = S.sharp !== false ? (S.fxaa ? 0.12 : 0.18) : 0;
  renderer.setRenderTarget(POST.on ? POST.rt : null);
  renderer.render(scene, cam);
  if (cam === camera && rifleHolder.visible && rifleHolder.children.length) {
    camera.near = 0.02; camera.far = 40; camera.updateProjectionMatrix(); camera.layers.set(VML);
    renderer.autoClear = false; scene.autoUpdate = false; renderer.clearDepth(); renderer.render(scene, camera);
    renderer.autoClear = true; scene.autoUpdate = true; camera.layers.set(0); camera.near = CAM_NEAR; camera.far = 12000; camera.updateProjectionMatrix();
  }
  if (POST.on) { renderer.setRenderTarget(null); renderer.render(POST.scene, POST.cam); }
}
window.SS = { opsOff, save, PAD, held: () => fireHeld,
  THREE, V3, scene, camera, terrainH, terrainG, PITS, pitAt, pitSeg, pitAdd, pitClear, pitExit, S, P, AIM, STANCE, HOOK, SHAKE, HM, LRF, COND, RIFLES, TUR, STATS, UNIT, BR,
  clamp, lerp, smooth, gauss, vnoise, windAt, stdElev, zeroAngle, mvNow, spawnBullet, killBullet, spawnPuff, spawnSpark, fxPuff, fxGlow,
  say,
  setWeather: (id) => { if (!WEATHER[id]) return; DN.on = false; S.weather = id; applyConditions(); applyWeatherVisuals(); },
  dnStart, dnStop, DN,
  suppress, toggleWeaponList, ROBOTS_ON, fxSmoke,
  setRumble: (v) => { if (AC && rumbleGain) rumbleGain.gain.setTargetAtTime(S.sound ? v : 0, AC.currentTime, 1.5); },
  obstHit, addObst, KURGANS,
  glowTex, puffTex, noiseHit, tone, getAC: () => (S.sound ? AC : null), getOut: () => OUT, audioInit, sndShotFar, sndCrack, sndImpact, stepSnd, playBuf, panOf, SND, getGun: () => GUN,
  curRifle, curTur, scopeOf, selectRifle, setAim, setStance, updateWeaponUI, setRangeVisible, openMenu, renderMenu, targetSeg, paintRing, paintSteel, inPoly, SIL,
  IS_TOUCH, getSimT: () => simT, reload, rifleHolder, report, updateStats,
  shadows: !!Q.sh, SUN_DIR, RSTANCE, rangeAt, marchTerrain, WIDX: (id) => RIFLES.findIndex((r) => r.id === id),
  getRenderer: () => renderer, REST, FL, freeLook, matPatch, opticSync, cycleOptic, setOptic, toggleSup, supOn, AR_IDS, SILN, arMain, toggleLaser, LASER, startAction, sfx, VM, dbgReload: (u) => { reloadT = reloadDur * (1 - u); }, dbgAct: (u) => { if (VM.act) VM.act.t = VM.act.dur * u; }, HIP_I, HIP_S, HIP_R, VMROT, setArmsSide, curTile, showTile, MAPM, FORESTS, riverZ, gullyX, VIS, setVision, sun, hemi, WEATHER, jump, input, SW, REC, Q, elevRad, emit, PSY, DR, setLean, updateTurUI, curScope,
};
/* ---------------- старт ---------------- */
applyConditions(); newWind(); applyWeatherVisuals(); applyMode();
resize();
P.yaw = 0; P.pitch = 0.004;
updateGrass(P.x, P.z);
showRifleModel(); updateWeaponUI(); updateAimUI(); updateStats();
$('hud').classList.add('off');
renderMenu();
requestAnimationFrame(loop);
if (S.autostart) { S.autostart = false; save(); setTimeout(() => startGame(true), 60); }
window.__game = { camera, fire, setAim, setStance, P, targets, STATS, COND, WIND, laser, AIM, turretStep, startGame, openCard, LRF };
// отладка: ускоренная симуляция без отрисовки
window.__game.R = () => ({ renderer, scene, DR, Q, updateGrass });
window.__game.sim = function (n, dt) { dt = dt || 0.033; for (let i = 0; i < n; i++) { simT += dt; if (HOOK.update) HOOK.update(dt, dt); updateBullets(dt); updateEffects(dt); } };
})();

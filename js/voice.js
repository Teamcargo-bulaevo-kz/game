/* Голоса и рация: короткие реплики командира, отделения и соседей (записи v_* в js/sounds.js).
   Рация — одна очередь с полосой и щелчком тангенты; крики рядом — со стороны бойца, тише с расстоянием.
   Паузы заданы нарочно длинными: реплика должна помогать, а не тараторить. */
(function () {
'use strict';
const SS = window.SS, S = SS.S, HOOK = SS.HOOK, P = SS.P, clamp = SS.clamp;
const VARS = {};   // ключ → ['ack.0a', …]
const last = {}, lastV = {};
let radioT = 0, shoutT = 0, busyR = 0, q = [], talking = 0;
const now = () => performance.now() / 1000;
const on = () => S.sound !== false && S.voc > 0.01 && SS.getAC() && SS.SND.st === 2;
function vars(k) {
  if (VARS[k]) return VARS[k];
  const pre = 'v_' + k + '.', a = Object.keys(SS.SND.raw).filter((n) => n.startsWith(pre)); return (VARS[k] = a);
}
function pickVar(k, who) {
  let a = vars(k); if (!a.length) return null;
  if (who) { const b = a.filter((n) => n.endsWith(who)); if (b.length) a = b; }
  if (a.length > 1) a = a.filter((n) => n !== lastV[k]);
  return (lastV[k] = a[(Math.random() * a.length) | 0]);
}
let CURVE = null;
function radioChain(AC, out, g) {   // узкая полоса и лёгкий перегруз, как в наушнике рации
  const hp = AC.createBiquadFilter(), lp = AC.createBiquadFilter(), ws = AC.createWaveShaper(), gg = AC.createGain();
  hp.type = 'highpass'; hp.frequency.value = 420; hp.Q.value = 0.8; lp.type = 'lowpass'; lp.frequency.value = 3100; lp.Q.value = 0.9;
  if (!CURVE) { CURVE = new Float32Array(257); for (let i = 0; i < 257; i++) { const x = i / 128 - 1; CURVE[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); } }
  ws.curve = CURVE; gg.gain.value = g; hp.connect(ws); ws.connect(lp); lp.connect(gg); gg.connect(out); return hp;
}
function play(R, gain, o) {
  const AC = SS.getAC(); if (!AC || !R) return 0;
  const s = AC.createBufferSource(), t = AC.currentTime + (o.delay || 0); s.buffer = R.b; s.playbackRate.value = o.rate || 1;
  const out = SS.getOut(), dur = R.b.duration / (o.rate || 1);
  if (o.radio) {
    const g = gain * 0.62; s.connect(radioChain(AC, out, g));
    SS.noiseHit(t - 0.0 , 0.05, 'bandpass', 2300, 0.1 * gain, 1.5); SS.noiseHit(t + dur + 0.1, 0.11, 'bandpass', 1900, 0.13 * gain, 1.2);   // тангента
    s.start(t + 0.07);
  } else {
    const lp = AC.createBiquadFilter(), g = AC.createGain(); lp.type = 'lowpass'; lp.frequency.value = o.lp || 9000; g.gain.value = gain; s.connect(lp); lp.connect(g);
    if (o.pan && AC.createStereoPanner) { const pn = AC.createStereoPanner(); pn.pan.value = clamp(o.pan, -0.8, 0.8); g.connect(pn); pn.connect(out); } else g.connect(out);
    s.start(t);
  }
  return dur;
}
// рация: keys — один ключ или цепочка («группа противника» + «направление север»)
function radio(keys, opt) {
  if (!on() || HOOK.dead && !(opt && opt.force)) return; opt = opt || {}; keys = [].concat(keys);
  const t = now(), k = keys[0]; if (t - (last[k] || -99) < (opt.cd || 18) || (!opt.force && t - radioT < (opt.gap || 5))) return;
  last[k] = t; if (opt.force) q = q.filter((e) => e.force); if (q.length > 1) return; q.push({ keys, t, force: !!opt.force }); pump();
}
function pump() {
  if (talking || !q.length) return; const t = now(); const e = q.shift(); if (t - e.t > 6 || !on()) { pump(); return; }
  const names = e.keys.map((k) => pickVar(k)).filter(Boolean); if (!names.length) return;
  talking = 1; radioT = t;
  Promise.all(names.map((n) => SS.SND.get(n))).then((bufs) => {
    let d = 0; if (on()) bufs.forEach((R, i) => { if (R) d += play(R, S.voc * 0.95, { radio: true, delay: d + i * 0.12, rate: 0.97 }) + 0.12; });
    radioT = now() + d; setTimeout(() => { talking = 0; pump(); }, d * 1000 + 350);
  }).catch(() => { talking = 0; });
}
// у каждого бойца свой тембр: голос и высота от номера
const vid = (u) => { if (u.vcR == null) { u.vcR = 0.92 + Math.random() * 0.17; u.vcA = Math.random() < 0.5 ? 'a' : 'b'; } return u; };
// крик бойца рядом
function shout(k, u, opt) {
  if (!on()) return; opt = opt || {}; const t = now();
  if (t - (last[k] || -99) < (opt.cd || 7) || t - shoutT < (opt.gap || 1.6)) return;
  let g = 1, pan = 0, lp = 9000, rate = 1, who = 'a';
  if (u) { const d = Math.hypot(u.pos.x - P.x, u.pos.z - P.z), R = opt.r || 45; if (d > R) return; g = clamp(9 / (d + 7), 0.16, 1); pan = SS.panOf(u.pos); lp = clamp(9000 - d * 130, 2600, 9000); vid(u); rate = u.vcR; who = u.vcA; } else g = 0.8;
  const n = pickVar(k, who); if (!n) return; last[k] = t; shoutT = t;
  SS.SND.get(n).then((R) => { if (R && on()) play(R, S.voc * 0.85 * g, { pan, lp, rate, delay: opt.delay || 0 }); });
}
/* сообщения ленты → голос; текст уже учитывает, за кого играем */
const D8 = ['север', 'северо-восток', 'восток', 'юго-восток', 'юг', 'юго-запад', 'запад', 'северо-запад'];
const RULES = [
  [/Группа противника.*направление — ([а-я-]+)/, (m) => radio(['group', 'dir' + Math.max(0, D8.indexOf(m[1]))], { cd: 24, gap: 9 })],
  [/Разведка \(/, 'recon', { cd: 45, gap: 9 }],
  [/ТРЕВОГА!/, 'alarm', { force: 1 }],
  [/у нас в тылу/, 'rear', { force: 1, cd: 30 }],
  [/бьёт из миномётов|вызвали артиллерию|Противник вызвал арт/i, 'incom', { force: 1, cd: 55 }],
  [/^По нам работает АГС/, 'ags', { cd: 40 }],
  [/Подкрепление прибыло/, 'reinf'], [/К противнику подошло подкрепление/, 'ereinf', { cd: 40 }],
  [/Атака захлебнулась/, 'fallback'], [/Перегруппировались|Противник выдохся — контратака/, 'attack', { cd: 40 }],
  [/общий бросок на противника/, 'rush'], [/Отход к зоне эвакуации/, 'evac', { force: 1 }], [/Высоту не удержать|Отходим (на|к) |отход (на|к) .*рубеж/i, 'retreat', { cd: 40 }],
  [/^Противник (идут|идёт) на штурм|^Противник переходит в контратаку|^Противник собрал всех/, 'eattack', { cd: 40 }],
  [/Противник ставит миномётами дымовую/, 'esmoke', { cd: 60 }],
  [/Затишье/, 'lull', { cd: 60 }], [/Прочесать местность/, 'clear', { cd: 60 }], [/Добить оставшихся/, 'finish', { cd: 60 }],
  [/Броня противника на позициях|^Противник ввёл технику/, 'armor', { cd: 40 }], [/^Вражеский .* уничтожен/, 'armordn', { cd: 12 }], [/К нам вышла бронетехника/, 'ourveh'],
  [/разведдрон противника|FPV-дрон противника/, 'drone', { cd: 30 }], [/Дрон противника сбит|дрон сбит!/, 'dronedn', { cd: 12 }], [/^Наш FPV пошёл/, 'fpv', { cd: 40 }],
  [/^Батарея: огонь!/, 'myarty', { cd: 8, gap: 1 }], [/^Батарея: 4 дымовых/, 'smokef', { cd: 8, gap: 1 }],
  [/^БК доставлен/, 'ammo', { cd: 8 }], [/^Стемнело/, 'night'],
  [/Точка .* наша!/, 'ptcap', { cd: 10 }], [/^Противник взял точку|^Точка .* потеряна/, 'ptlost', { cd: 10 }],
  [/^Взлёт! Отпустите/, 'heli', { cd: 20 }],
  [/^Тройка: (принял|за тобой|держим|прикрываем|вперёд|отходим)/, () => shout('ack', near(60), { cd: 1, gap: -1, delay: 0.85, r: 70 })],
  [/^Вы: /, () => shout('ack', near(60), { cd: 3, gap: -1, delay: 0.9, r: 70 })],
  [/^Отделение: по машинам/, () => shout('mount', null)], [/Спешиться!|^Десант, к машине/, () => shout('dismount', null)],
  [/^ПОЖАР в машине/, () => shout('fire_veh', null, { gap: 0 })],
  [/^Вы попали по своему/, () => shout('ff', near(80), { gap: 0, r: 90 })],
  [/^Ранен командир/, () => shout('cdrhurt', near(60), { r: 70 })],
];
function near(r) {   // ближайший живой боец отделения, иначе любой свой
  const D = HOOK._dbg; if (!D) return null; let b = null, bd = r; const PL = D.PL;
  for (const u of D.units) { if (!u.alive || u.down || u.team !== PL.team) continue; let d = Math.hypot(u.pos.x - P.x, u.pos.z - P.z); if (u.squad && u.squad === PL.squad) d *= 0.4; if (d < bd) { bd = d; b = u; } }
  return b;
}
function onFeed(text) {
  if (!on()) return;
  for (const [re, k, o] of RULES) { const m = re.exec(text); if (m) { if (typeof k === 'function') k(m); else radio(k, o); return; } }
}
SS.VOICE = { radio, shout, onFeed, near, order: (c) => { const k = { follow: 'o_follow', hold: 'o_hold', fire: 'o_fire', cover: 'o_cover', advance: 'o_adv', back: 'o_back' }[c]; if (k) shout(k, null, { cd: 1.5, gap: 0.3 }); }, rules: RULES, vars, _q: () => q, _last: last };
})();

/* Режим «Матчи»: короткие командные бои на компактных картах.
   Профиль бойца (опыт, уровни, звания), открытие оружия, лестница из 12 уровней со звёздами, быстрый матч. */
(function () {
'use strict';
const SS = window.SS;
if (!SS) return;
const S = SS.S, RIFLES = SS.RIFLES;
const $ = (id) => document.getElementById(id);
const KEY = 'stepMatch';
const RANKS = ['Рядовой', 'Ефрейтор', 'Младший сержант', 'Сержант', 'Старший сержант', 'Старшина', 'Прапорщик', 'Старший прапорщик', 'Младший лейтенант', 'Лейтенант', 'Старший лейтенант', 'Капитан', 'Майор', 'Подполковник', 'Полковник', 'Генерал-майор', 'Генерал-лейтенант', 'Генерал-полковник', 'Генерал армии', 'Маршал'];
const UNLOCK = { ak: 1, akm: 1, m16: 1, m4: 2, ak12: 2, svd: 3, g3: 3, rpk: 4, aug: 4, vss: 5, hk416: 5, pkm: 6, val: 6, sv98: 7, scar: 7, m24: 8, awm: 9, t5000: 10, ksvk: 12, m107: 14 };
const RPG_LVL = 5;
const MAPS = { village: 'Деревня', hill: 'Высота 112', camp: 'Лагерь', efort: 'Опорник' };
const MODES = { tdm: 'Командный бой', dom: 'Захват точек', elim: 'Ликвидация' };
const MODE_NOTE = { tdm: 'Возрождение через 5 с. Побеждает команда, первой набравшая нужное число убийств.', dom: 'Три точки А, Б, В. Стойте у флага, чтобы взять точку; каждая точка приносит очки.', elim: 'Раунды без возрождения: выбыл — смотрите за своими. Побеждает команда, выигравшая нужное число раундов.' };
const DIFF = ['Новобранец', 'Боец', 'Ветеран', 'Элита'];
// «Наступление»: участки фронта (геометрия — в battle.js) и роли
const ADV_SECT = {
  south: { name: 'Высота 112 — Переправа', pts: ['Деревня', 'Высота 112', 'Посадка', 'Курган', 'Переправа'], note: 'Юг карты. У зелёных деревня и высота 112 с траншеями, у серых курган и брод у реки, посадка посередине ничья.' },
  north: { name: 'Переправа — Опорник', pts: ['Курганы', 'Поле', 'Лесополоса', 'Балка', 'Опорник'], note: 'Север, за рекой. Курганы и голое поле у зелёных, серые держат балку и укреплённую деревню-опорник, лесополоса посередине ничья.' },
};
const ADV_ROLE_IDS = ['rifle', 'mg', 'medic', 'rpg', 'sniper', 'lead'];
const LEVELS = [
  { title: 'Первый бой', map: 'camp', mode: 'tdm', n: 3, diff: 0, goal: 10, brief: 'Лагерь за высотой, три на три. Освойтесь: перебежки от укрытия к укрытию, стрельба короткими.' },
  { title: 'Деревня', map: 'village', mode: 'tdm', n: 4, diff: 0, goal: 16, brief: 'Бой среди домов и заборов. Держитесь углов, не стойте в проулках.' },
  { title: 'Три флага', map: 'camp', mode: 'dom', n: 4, diff: 1, goal: 100, brief: 'Первый захват точек: возьмите две из трёх и удержите.' },
  { title: 'Один шанс', map: 'village', mode: 'elim', n: 3, diff: 1, goal: 3, brief: 'Ликвидация: без возрождения. Три победы в раундах.' },
  { title: 'Высота 112', map: 'hill', mode: 'tdm', n: 5, diff: 1, goal: 22, brief: 'Траншеи на вершине и склоны. Кто держит гребень — тот видит всех.' },
  { title: 'Опорник серых', map: 'efort', mode: 'dom', n: 5, diff: 1, goal: 150, brief: 'Укреплённый пункт: окопы, блиндажи, мешки с песком. Точки в глубине обороны.' },
  { title: 'Ночная деревня', map: 'village', mode: 'tdm', n: 5, diff: 2, goal: 22, weather: 'night', brief: 'Ночь. Включайте ПНВ или тепловизор (кнопка «Ещё»), не светитесь лазером зря.' },
  { title: 'Штурм высоты', map: 'hill', mode: 'dom', n: 6, diff: 2, goal: 150, brief: 'Шесть на шесть за три точки на высоте. Противник — ветераны.' },
  { title: 'Без права на ошибку', map: 'camp', mode: 'elim', n: 4, diff: 2, goal: 4, brief: 'Ликвидация четыре на четыре, до четырёх побед.' },
  { title: 'Мясорубка', map: 'efort', mode: 'tdm', n: 8, diff: 2, goal: 40, brief: 'Восемь на восемь в окопах опорника. Гранаты решают.' },
  { title: 'Туман войны', map: 'village', mode: 'dom', n: 6, diff: 3, goal: 150, weather: 'fog', brief: 'Густой туман, видимость сто метров. Противник — элита.' },
  { title: 'Последний рубеж', map: 'hill', mode: 'elim', n: 5, diff: 3, goal: 4, brief: 'Финал: ликвидация пять на пять против элиты.' },
];
const need = (L) => 600 + 250 * (L - 1);
function levelOf(xp) { let L = 1, rest = Math.max(0, xp | 0); while (rest >= need(L) && L < 99) { rest -= need(L); L++; } return { L, cur: rest, need: need(L) }; }
const rankOf = (L) => RANKS[Math.min(RANKS.length - 1, L - 1)];
function load() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { p = null; }
  p = p && typeof p === 'object' ? p : {};
  const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const out = { xp: n(p.xp), m: n(p.m), w: n(p.w), l: n(p.l), k: n(p.k), d: n(p.d), a: n(p.a), hs: n(p.hs), best: n(p.best), ladder: Math.min(LEVELS.length - 1, n(p.ladder)), stars: {}, q: {} };
  if (p.stars && typeof p.stars === 'object') for (const k in p.stars) { const i = n(k); if (i < LEVELS.length) out.stars[i] = Math.min(3, n(p.stars[k])); }
  const q = p.q && typeof p.q === 'object' ? p.q : {};
  const a = p.adv && typeof p.adv === 'object' ? p.adv : {};
  out.adv = { sec: ADV_SECT[a.sec] ? a.sec : 'south', n: [12, 16, 24].indexOf(+a.n) >= 0 ? +a.n : 16, diff: Math.min(3, n(a.diff === undefined ? 1 : a.diff)), side: a.side === 'r' ? 'r' : 'h', role: ADV_ROLE_IDS.indexOf(a.role) >= 0 ? a.role : 'rifle' };
  out.q = { mode: MODES[q.mode] ? q.mode : 'tdm', map: MAPS[q.map] ? q.map : 'village', n: [3, 5, 8].indexOf(+q.n) >= 0 ? +q.n : 5, diff: Math.min(3, n(q.diff === undefined ? 1 : q.diff)), weapon: UNLOCK[q.weapon] ? q.weapon : 'ak' };
  return out;
}
function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* хранилище может быть недоступно */ } }
function persistSettings() { try { localStorage.setItem('stepSniper', JSON.stringify(S)); } catch (e) { /* ignore */ } }
const wName = (id) => { const r = RIFLES.find((q) => q.id === id); return r ? r.name : id; };
const open = (id, L) => (UNLOCK[id] || 99) <= L;

function launch(cfg) {
  const p = load(), L = levelOf(p.xp).L;
  if (!open(cfg.weapon, L)) cfg.weapon = 'ak';
  cfg.second = L >= RPG_LVL ? 'rpg' : null;
  if (SS.opsOff) SS.opsOff();
  const wx = cfg.weather && cfg.weather !== S.weather ? cfg.weather : null;
  S.mplay = true; S.match = cfg; S.campaign = null; S.gmode = 'battle';
  if (wx) S.weather = wx;
  const direct = !wx && SS.MAPM === 'battle' && SS.HOOK.startBattle && window.__game && window.__game.startGame;
  if (direct) { persistSettings(); $('endScr').hidden = true; window.__game.startGame(true); return; }
  S.autostart = true; persistSettings(); location.reload();
}
function levelCfg(i, weapon) { const lv = LEVELS[i]; return { mode: lv.mode, map: lv.map, n: lv.n, diff: lv.diff, goal: lv.goal, level: i, title: lv.title, weather: lv.weather || null, weapon }; }
let lastRes = null;
function finish(res) {
  const p = load(), before = levelOf(p.xp);
  const lines = []; let xp = 0;
  for (const k in res.xpLog) { lines.push([k, res.xpLog[k]]); xp += res.xpLog[k]; }
  const bonus = res.won ? 400 : res.draw ? 200 : 120;
  lines.push([res.won ? 'Победа' : res.draw ? 'Ничья' : 'За участие', bonus]); xp += bonus;
  if (res.mvp) { lines.push(['Лучший в матче', 150]); xp += 150; }
  let stars = null;
  if (res.level != null && LEVELS[res.level]) {
    stars = res.won ? 1 + (res.kd >= 1.5 ? 1 : 0) + (res.kd >= 1.5 && res.mvp ? 1 : 0) : 0;
    const old = p.stars[res.level] || 0;
    if (res.won && !old) { lines.push(['Уровень пройден впервые', 300]); xp += 300; }
    if (stars > old) p.stars[res.level] = stars;
    if (res.won) p.ladder = Math.max(p.ladder, Math.min(LEVELS.length - 1, res.level + 1));
  }
  p.xp += xp; p.m++; if (res.won) p.w++; else if (!res.draw) p.l++;
  p.k += res.kills; p.d += res.deaths; p.a += res.assists; p.hs += res.hs; p.best = Math.max(p.best, res.streak || 0);
  save(p);
  const after = levelOf(p.xp);
  const unlocks = Object.keys(UNLOCK).filter((id) => UNLOCK[id] > before.L && UNLOCK[id] <= after.L).map(wName);
  if (before.L < RPG_LVL && after.L >= RPG_LVL) unlocks.push('РПГ-7В вторым оружием');
  lastRes = res;
  render();
  return { xp, lines, after, rank: rankOf(after.L), levelUp: after.L > before.L, unlocks, stars };
}

// ---------- меню ----------
let sel = null;
function chipRow(box, items, cur, cb) {
  while (box.firstChild) box.removeChild(box.firstChild);
  for (const [id, label, lock] of items) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (id === cur ? ' on' : '') + (lock ? ' lock' : '');
    b.textContent = label; b.disabled = !!lock;
    b.addEventListener('click', () => cb(id)); box.appendChild(b);
  }
}
function build() {
  if ($('secMatch')) return;
  const sec = document.createElement('section'); sec.id = 'secMatch';
  sec.innerHTML = '<h3>Матчи — уровни и звания</h3><div id="mProf" class="mprof"></div>' +
    '<h3 style="margin-top:12px">Лестница уровней</h3><div id="mLadder" class="mladder"></div><p class="note" id="mLvlNote"></p>' +
    '<h3 style="margin-top:12px">Быстрый матч</h3><div id="qMode" class="chips"></div><p class="note" id="qModeNote"></p>' +
    '<div id="qMap" class="chips" style="margin-top:6px"></div><div id="qN" class="chips" style="margin-top:6px"></div><div id="qDiff" class="chips" style="margin-top:6px"></div>' +
    '<h3 style="margin-top:10px">Оружие в матчах</h3><div id="qWeap" class="chips"></div><p class="note" id="qWeapNote"></p>' +
    '<div class="pslot" data-slot="match" style="margin-top:10px"></div>' +
    '<div class="rowbtns pgo"><button class="go" id="qGo" type="button">Быстрый матч</button></div>';
  const pm = $('pMatch') || document.querySelector('#menu .mwrap');
  if (!pm) return;
  pm.appendChild(sec);
  $('qGo').addEventListener('click', () => { const p = load(); launch({ mode: p.q.mode, map: p.q.map, n: p.q.n, diff: p.q.diff, weapon: p.q.weapon, level: null }); });
  const pa = $('pAdv');
  if (pa && !$('secAdv')) {
    const a = document.createElement('section'); a.id = 'secAdv';
    a.innerHTML = '<div id="aProf" class="mprof"></div>' +
      '<h3 style="margin-top:12px">Участок фронта</h3><div id="aSec" class="chips"></div><div id="aMap" class="advmap"></div><p class="note" id="aSecNote"></p>' +
      '<div class="advrow" style="margin-top:10px"><div><h3>Численность</h3><div id="aN" class="chips"></div></div><div><h3>Противник</h3><div id="aDiff" class="chips"></div></div></div>' +
      '<div class="advrow" style="margin-top:10px"><div><h3>Сторона</h3><div id="aSide" class="chips"></div></div><div><h3>Роль</h3><div id="aRole" class="chips"></div><p class="note" id="aRoleNote"></p></div></div>' +
      '<div class="pslot" data-slot="adv" style="margin-top:10px"></div>' +
      '<p class="note">Пять точек по цепочке. Брать можно только ближайшую к своим точку — тылы не обойти. Точка берётся, когда в её зоне ваших больше, чем чужих. У каждой стороны тикеты: −1 за каждого погибшего (поднятый санитаром не в счёт), −10 за потерянную точку, и медленная убыль у того, у кого точек меньше. Победа — когда у противника кончились тикеты или взяты все пять точек. Тяжело раненых поднимают санитары; погибшие высаживаются на базе, на своей точке вне боя или на точке сбора командира.</p>' +
      '<div class="rowbtns pgo"><button class="go" id="aGo" type="button">В наступление</button></div>';
    pa.appendChild(a);
    $('aGo').addEventListener('click', () => { const p = load(), A = p.adv; launch({ mode: 'adv', map: A.sec, n: A.n, diff: A.diff, side: A.side, role: A.role, weapon: p.q.weapon, level: null }); });
  }
}
function roleName(id) { const R = SS.HOOK.advRoles; return R && R[id] ? R[id].n : id; }
function roleNote(id) { const R = SS.HOOK.advRoles; return R && R[id] ? R[id].txt : ''; }
function renderAdv(p) {
  const box = $('aProf'); if (!box) return;
  const lv = levelOf(p.xp), A = p.adv, sec = ADV_SECT[A.sec];
  box.innerHTML = '<div class="mrank"><b>' + lv.L + '</b><i>ур.</i></div><div class="minfo"><div class="mrn">' + rankOf(lv.L) + '</div><div class="mpbar"><i style="width:' + Math.round(lv.cur / lv.need * 100) + '%"></i></div><div class="mxs">' + lv.cur + ' / ' + lv.need + ' опыта · опыт общий с «Матчами»</div></div>';
  const setA = (k, v) => { const pp = load(); pp.adv[k] = v; save(pp); render(); };
  chipRow($('aSec'), Object.keys(ADV_SECT).map((k) => [k, ADV_SECT[k].name]), A.sec, (v) => setA('sec', v));
  const m = $('aMap'); while (m.firstChild) m.removeChild(m.firstChild);
  sec.pts.forEach((nm, i) => { const e = document.createElement('i'); e.className = i < 2 ? 'h' : i > 2 ? 'r' : ''; e.textContent = 'АБВГД'[i] + ' ' + nm; m.appendChild(e); if (i < 4) m.appendChild(document.createTextNode('→')); });
  $('aSecNote').textContent = sec.note + ' Зелёные начинают с юга, серые — с севера.';
  chipRow($('aN'), [[12, '12 на 12'], [16, '16 на 16'], [24, '24 на 24']], A.n, (v) => setA('n', v));
  chipRow($('aDiff'), DIFF.map((nm, i) => [i, nm]), A.diff, (v) => setA('diff', v));
  chipRow($('aSide'), [['h', 'Зелёные (юг)'], ['r', 'Серые (север)']], A.side, (v) => setA('side', v));
  chipRow($('aRole'), ADV_ROLE_IDS.map((id) => [id, roleName(id)]), A.role, (v) => setA('role', v));
  $('aRoleNote').textContent = roleNote(A.role) + ' Роль можно сменить при каждой высадке.';
}
function render() {
  build();
  if (window.SS && SS.showTile) SS.showTile();
  const box = $('mProf'); if (!box) return;
  const p = load(), lv = levelOf(p.xp), L = lv.L;
  renderAdv(p);
  const nextU = Object.keys(UNLOCK).filter((id) => UNLOCK[id] > L).sort((a, b) => UNLOCK[a] - UNLOCK[b])[0];
  const kd = (p.k / Math.max(1, p.d)).toFixed(2);
  box.innerHTML = '<div class="mrank"><b>' + L + '</b><i>ур.</i></div><div class="minfo"><div class="mrn">' + rankOf(L) + '</div>' +
    '<div class="mpbar"><i style="width:' + Math.round(lv.cur / lv.need * 100) + '%"></i></div>' +
    '<div class="mxs">' + lv.cur + ' / ' + lv.need + ' опыта · матчей ' + p.m + ' · побед ' + p.w + ' · У/С ' + kd + ' · лучшая серия ' + p.best + '</div>' +
    (nextU ? '<div class="mxs">Следующее оружие: ' + wName(nextU) + ' — на ' + UNLOCK[nextU] + ' уровне</div>' : '<div class="mxs">Открыто всё оружие</div>') + '</div>';
  // лестница
  const lad = $('mLadder');
  while (lad.firstChild) lad.removeChild(lad.firstChild);
  LEVELS.forEach((lvl, i) => {
    const b = document.createElement('button'); b.type = 'button';
    const ok = i <= p.ladder, st = p.stars[i] || 0;
    b.className = 'mlv' + (sel === i ? ' on' : '') + (ok ? '' : ' lock') + (st ? ' done' : '');
    b.disabled = !ok;
    b.innerHTML = '<span class="n">' + (i + 1) + '</span><span class="t">' + (ok ? lvl.title : '🔒') + '</span><span class="s">' + '★'.repeat(st) + '<i>' + '★'.repeat(3 - st) + '</i></span>';
    b.addEventListener('click', () => { sel = i; render(); });
    lad.appendChild(b);
  });
  const note = $('mLvlNote');
  while (note.firstChild) note.removeChild(note.firstChild);
  if (sel != null && sel <= p.ladder) {
    const lvl = LEVELS[sel], h = document.createElement('b');
    h.textContent = (sel + 1) + '. ' + lvl.title;
    note.appendChild(h);
    note.appendChild(document.createTextNode(' — ' + MODES[lvl.mode] + ', ' + MAPS[lvl.map] + ', ' + lvl.n + '×' + lvl.n + ', противник: ' + DIFF[lvl.diff] + (lvl.weather ? ', ' + (lvl.weather === 'night' ? 'ночь' : 'туман') : '') + '. ' + lvl.brief));
    const go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.style.marginTop = '8px'; go.textContent = 'Играть уровень ' + (sel + 1);
    go.addEventListener('click', () => launch(levelCfg(sel, load().q.weapon)));
    note.appendChild(document.createElement('br')); note.appendChild(go);
  } else note.textContent = 'Пройдено уровней: ' + Object.keys(p.stars).filter((k) => p.stars[k] > 0).length + ' из ' + LEVELS.length + '. Победа открывает следующий уровень. ★ — победа, ★★ — и соотношение убийств к смертям не ниже 1,5, ★★★ — и лучший в матче.';
  // быстрый матч
  const q = p.q, setQ = (k, v) => { const pp = load(); pp.q[k] = v; save(pp); render(); };
  chipRow($('qMode'), Object.keys(MODES).map((k) => [k, MODES[k]]), q.mode, (v) => setQ('mode', v));
  $('qModeNote').textContent = MODE_NOTE[q.mode];
  chipRow($('qMap'), Object.keys(MAPS).map((k) => [k, MAPS[k]]), q.map, (v) => setQ('map', v));
  chipRow($('qN'), [[3, '3 на 3'], [5, '5 на 5'], [8, '8 на 8']], q.n, (v) => setQ('n', v));
  chipRow($('qDiff'), DIFF.map((n, i) => [i, 'Противник: ' + n]), q.diff, (v) => setQ('diff', v));
  chipRow($('qWeap'), Object.keys(UNLOCK).sort((a, b) => UNLOCK[a] - UNLOCK[b]).map((id) => [id, open(id, L) ? wName(id) : '🔒 ' + wName(id) + ' · ' + UNLOCK[id] + ' ур.', !open(id, L)]), open(q.weapon, L) ? q.weapon : 'ak', (v) => setQ('weapon', v));
  $('qWeapNote').textContent = 'Основное оружие для всех матчей' + (L >= RPG_LVL ? ' + РПГ-7В с одной гранатой на жизнь.' : '. РПГ-7В вторым оружием — с ' + RPG_LVL + ' уровня.') + ' Серии убийств: 3 — разведка БПЛА, 5, 8 и 12 — миномётный удар (кнопка «УДАР» — по точке прицела).';
}
const nx = $('endNext');
if (nx) nx.addEventListener('click', () => { if (S.mplay && lastRes && lastRes.won && lastRes.level != null && lastRes.level + 1 < LEVELS.length) launch(levelCfg(lastRes.level + 1, load().q.weapon)); });
window.MATCHUI = { levels: LEVELS, finish, launch, render, levelOf, rankOf, sectors: ADV_SECT };
render();
setTimeout(render, 0);   // роли «Наступления» описаны в battle.js — он грузится следом
})();

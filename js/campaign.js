/* Кампания «Степной фронт»: миссии с брифингом, погодой, расстановками и подкреплениями. Прогресс — в localStorage. */
(function () {
'use strict';
const SS = window.SS, S = SS.S, $ = (id) => document.getElementById(id);
const KEY = 'stepCampaign';
const MISSIONS_BOT = [
  { title: 'Высота 112', brief: 'Рассвет. Разведка докладывает: группа боевых роботов идёт к высоте 112 со стороны дальних холмов. Взвод отдыхает в лагере за высотой. По тревоге — занять траншеи и удержать высоту. Через пару минут из-за холмов выйдет вторая волна.',
    cfg: { scen: 'def', foe: 'bot', nH: 18, nR: 6, weather: 'clear' },
    events: [{ t: 150, type: 'reinf', team: 'r', n: 4, msg: 'Вторая волна вышла из-за холмов' }] },
  { title: 'Ночная тревога', brief: 'Ночь. Роботы пытаются взять высоту в темноте. Ближе к полуночи небо затянет — станет кромешно темно. ПНВ, осветительные ракеты, лазер. Под утро с юга подойдёт подкрепление.',
    cfg: { scen: 'def', foe: 'bot', nH: 22, nR: 7, weather: 'night' },
    events: [{ t: 110, type: 'weather', to: 'dark', msg: 'Небо затянуло — кромешная тьма' }, { t: 150, type: 'reinf', team: 'h', n: 8, msg: 'Свои с юга — держитесь!' }, { t: 230, type: 'reinf', team: 'r', n: 3 }] },
  { title: 'Переправа', brief: 'Туман над рекой. Взвод держит южный берег у брода. Серые попытаются форсировать реку. Не дать переправиться: держите рубеж, бейте на воде, когда противник замедлится.',
    cfg: { scen: 'wall', map: 'crossing', foe: 'man', nH: 20, nR: 24, weather: 'fog' },
    events: [{ t: 110, type: 'reinf', team: 'r', n: 8, msg: 'Противник подтянул резерв к броду' }, { low: 0.45, lowTeam: 'h', type: 'reinf', team: 'h', n: 8, msg: 'Резерв батальона на подходе' }] },
  { title: 'Десант', brief: 'Дождь. Роботы закрепились на высоте 112. Ваш взвод высаживается в 500 м после артподготовки, под дымовой стеной. Второй эшелон подойдёт позже — не ждите его, давите огнём и обходите.',
    cfg: { scen: 'att', foe: 'bot', nH: 26, nR: 7, weather: 'rain' },
    events: [{ t: 140, type: 'reinf', team: 'h', n: 8, msg: 'Второй эшелон вышел к ЛЗ' }] },
  { title: 'Курганы', brief: 'Пасмурно. Встречный бой в открытой степи у курганов. Курганы и камни — главная опора: занимайте их раньше противника, держите фланги.',
    cfg: { scen: 'wall', map: 'kurgans', foe: 'man', nH: 34, nR: 26, weather: 'cloudy' },
    events: [{ t: 150, type: 'reinf', team: 'h', n: 6 }, { t: 170, type: 'reinf', team: 'r', n: 6 }] },
  { title: 'Лесополоса', brief: 'Закат. Роботы прорвались к дальней лесополосе. Выбить их, пока не стемнело, — темнеет быстро. Деревья держат пули: двигайтесь от ствола к стволу.',
    cfg: { scen: 'wall', map: 'forest', foe: 'bot', nH: 36, nR: 7, weather: 'dusk' },
    events: [{ t: 170, type: 'weather', to: 'night', msg: 'Стемнело' }, { t: 200, type: 'reinf', team: 'r', n: 3, msg: 'Роботы подтянули резерв' }, { t: 120, type: 'reinf', team: 'h', n: 8, msg: 'Соседний взвод заходит с фланга' }] },
  { title: 'Последний рубеж', brief: 'Кромешная ночь. Главные силы роботов идут на высоту 112. Держаться до подхода батальона. Будет тяжело.',
    cfg: { scen: 'def', foe: 'bot', nH: 40, nR: 16, weather: 'dark' },
    events: [{ t: 100, type: 'reinf', team: 'r', n: 6, msg: 'Ещё одна волна роботов' }, { t: 220, type: 'reinf', team: 'r', n: 6 }, { t: 270, type: 'reinf', team: 'h', n: 12, msg: 'Батальон подошёл! Контратака!' }],
    outro: 'Высота устояла. На рассвете батальон погнал роботов на север. В брошенном корпусе нашли карту: машинами управляет узел связи в степи, и охраняют его люди в сером.' },
  { title: 'Узел связи', brief: 'Глава II. Пленный рассказал о сети антенн, через которую серые управляют роботами. Шесть позиций (А–Е) держат роботы-охранники. Захватите и держите точки, пока их билеты не кончатся.',
    cfg: { scen: 'points', foe: 'bot', nH: 36, nR: 8, weather: 'cloudy' },
    events: [{ t: 160, type: 'reinf', team: 'r', n: 4, msg: 'Роботы перебрасывают резерв к антеннам' }],
    outro: 'Антенны молчат, роботы в округе встали. Но серые уже знают, где мы, и стягивают пехоту.' },
  { title: 'Контрудар', brief: 'Глава II. Серые пошли в контратаку, чтобы вернуть узел связи. Это пехота, такая же, как мы: работает от укрытий и обходит. Удержите большинство точек.',
    cfg: { scen: 'points', foe: 'man', nH: 34, nR: 38, weather: 'rain' },
    events: [{ t: 120, type: 'reinf', team: 'r', n: 8, msg: 'Подошла рота серых' }, { low: 0.5, lowTeam: 'h', type: 'reinf', team: 'h', n: 10, msg: 'Соседи прислали взвод' }],
    outro: 'Контрудар отбит. Среди убитых нашли офицера: при нём приказ собрать силы у бывшего совхоза за рекой.' },
  { title: 'Ночной рейд', brief: 'Глава III. Ночь, луны нет. Небольшая группа скрытно выходит к позициям серых за рекой. Держитесь дальше от огня и стреляйте первыми. ПНВ и лазер вам в помощь.',
    cfg: { scen: 'wall', map: 'crossing', foe: 'man', nH: 18, nR: 16, weather: 'dark' },
    events: [{ t: 160, type: 'reinf', team: 'r', n: 4, msg: 'У серых тревога, поднимают резерв' }],
    outro: 'Склад серых горит. Теперь главное: их штаб в степи, на шести укреплённых точках.' },
  { title: 'Степной штаб', brief: 'Глава III. Решающий бой. Штаб серых: шесть точек, люди и роботы вместе. Батальон атакует всеми силами. Берите точки, тащите раненых к санитарам, не давайте себя прижать огнём.',
    cfg: { scen: 'points', foe: 'man', nH: 48, nR: 52, weather: 'dusk' },
    events: [{ t: 150, type: 'weather', to: 'night', msg: 'Стемнело: бой идёт в темноте' }, { t: 140, type: 'reinf', team: 'r', n: 10, msg: 'Серые бросили в бой последний резерв' }, { t: 200, type: 'reinf', team: 'h', n: 12, msg: 'Второй батальон вступил в бой!' }],
    outro: 'Штаб взят. Степь затихла: роботы стоят, серые сдаются. Война здесь закончилась. Спасибо, снайпер.' },
];
// пока роботы скрыты — кампания против «серых» (люди против людей)
const MISSIONS_MAN = [
  { title: 'Высота 112', brief: 'Глава I. Рассвет. Разведка докладывает: рота «серых» выдвигается к высоте 112 из-за дальних холмов. Взвод отдыхает в лагере за высотой. По тревоге — занять траншеи и удержать высоту. Через пару минут подойдёт вторая волна.',
    cfg: { scen: 'def', foe: 'man', nH: 18, nR: 18, weather: 'clear' },
    events: [{ t: 150, type: 'reinf', team: 'r', n: 8, msg: 'Вторая волна серых вышла из-за холмов' }] },
  { title: 'Ночная тревога', brief: 'Глава I. Ночь. Серые пытаются взять высоту в темноте. Ближе к полуночи небо затянет — станет кромешно темно. ПНВ, осветительные ракеты, лазер. Под утро с юга подойдёт подкрепление.',
    cfg: { scen: 'def', foe: 'man', nH: 22, nR: 24, weather: 'night' },
    events: [{ t: 110, type: 'weather', to: 'dark', msg: 'Небо затянуло — кромешная тьма' }, { t: 150, type: 'reinf', team: 'h', n: 8, msg: 'Свои с юга — держитесь!' }, { t: 230, type: 'reinf', team: 'r', n: 6 }] },
  MISSIONS_BOT[2],
  { title: 'Десант', brief: 'Глава I. Дождь. Серые закрепились на высоте 112. Ваш взвод высаживается в 500 м после артподготовки, под дымовой стеной. Второй эшелон подойдёт позже — не ждите его: давите огнём, обходите, берегите людей.',
    cfg: { scen: 'att', foe: 'man', nH: 26, nR: 20, weather: 'rain' },
    events: [{ t: 140, type: 'reinf', team: 'h', n: 8, msg: 'Второй эшелон вышел к ЛЗ' }] },
  MISSIONS_BOT[4],
  { title: 'Лесополоса', brief: 'Глава I. Закат. Серые прорвались к дальней лесополосе. Выбить их, пока не стемнело, — темнеет быстро. Деревья держат пули: двигайтесь от ствола к стволу.',
    cfg: { scen: 'wall', map: 'forest', foe: 'man', nH: 30, nR: 26, weather: 'dusk' },
    events: [{ t: 170, type: 'weather', to: 'night', msg: 'Стемнело' }, { t: 200, type: 'reinf', team: 'r', n: 6, msg: 'Серые подтянули резерв' }, { t: 120, type: 'reinf', team: 'h', n: 8, msg: 'Соседний взвод заходит с фланга' }] },
  { title: 'Последний рубеж', brief: 'Глава I. Кромешная ночь. Главные силы серых идут на высоту 112. Держаться до подхода батальона. Если высоту не удержать — отходите в деревню, но людей сберегите.',
    cfg: { scen: 'def', foe: 'man', nH: 36, nR: 40, weather: 'dark' },
    events: [{ t: 100, type: 'reinf', team: 'r', n: 10, msg: 'Ещё одна волна серых' }, { t: 220, type: 'reinf', team: 'r', n: 10 }, { t: 270, type: 'reinf', team: 'h', n: 12, msg: 'Батальон подошёл! Контратака!' }],
    outro: 'Высота устояла. На рассвете батальон погнал серых на север. У пленного офицера нашли карту: наступлением управляют через узел связи в степи.' },
  { title: 'Узел связи', brief: 'Глава II. Шесть позиций узла связи (А–Е) держит охрана серых. Захватите и держите точки, пока их билеты не кончатся. Двигайтесь от укрытия к укрытию.',
    cfg: { scen: 'points', foe: 'man', nH: 32, nR: 30, weather: 'cloudy' },
    events: [{ t: 160, type: 'reinf', team: 'r', n: 6, msg: 'Серые перебрасывают резерв к антеннам' }],
    outro: 'Связь у серых нарушена. Но они знают, где мы, и стягивают силы для контрудара.' },
  MISSIONS_BOT[8], MISSIONS_BOT[9],
  { title: 'Бронегруппа', brief: 'Глава III. Пасмурно. Серые идут на высоту с бронетехникой: сначала БТР с десантом, следом — БМП-2 с ПТУР. Гранатомётчиков беречь, бить машины в борт и корму, десант отсекать огнём. У нас свой БТР с наводчиком и «Тигр».',
    cfg: { scen: 'def', foe: 'man', nH: 26, nR: 24, weather: 'cloudy' },
    events: [{ t: 45, type: 'veh', team: 'r', kind: 'btr', pass: 6, msg: 'БТР-80 с десантом идёт на высоту' }, { t: 150, type: 'veh', team: 'r', kind: 'bmp', pass: 5, msg: 'лязг гусениц — БМП-2!' }, { t: 210, type: 'reinf', team: 'r', n: 8, msg: 'За бронёй идёт пехота' }],
    outro: 'Бронегруппа серых сгорела на склонах. Пора отвечать тем же.' },
  { title: 'Броня на рассвете', brief: 'Глава III. Рассвет. Встречный бой у курганов. В этот раз у взвода БМП-2: 30-мм пушка и ПТУР (кнопка «ПТУР» или T на месте наводчика). У серых тоже есть машины — выбейте их первыми, потом давите пехоту.',
    cfg: { scen: 'wall', map: 'kurgans', foe: 'man', nH: 28, nR: 30, weather: 'dawn', veh: 'bmp' },
    events: [{ t: 30, type: 'veh', team: 'r', kind: 'btr', pass: 4 }, { t: 120, type: 'veh', team: 'h', kind: 'btr', pass: 6, msg: 'БТР соседей с десантом' }, { t: 160, type: 'veh', team: 'r', kind: 'bmp', pass: 4 }, { t: 200, type: 'reinf', team: 'r', n: 6 }] },
  Object.assign({}, MISSIONS_BOT[10], { brief: 'Глава III. Решающий бой. Штаб серых — шесть укреплённых точек. Батальон атакует всеми силами. Берите точки, тащите раненых к санитарам, ставьте дым и не давайте себя прижать огнём.', outro: 'Штаб взят. Степь затихла: серые сдаются. Война здесь закончилась. Спасибо, снайпер.' }),
];
const MISSIONS = window.SS && window.SS.ROBOTS_ON ? MISSIONS_BOT : MISSIONS_MAN;
function prog() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{"done":0}');
    return { done: Math.max(0, Math.min(MISSIONS.length, Math.floor(Number(p && p.done) || 0))) };
  } catch (e) { return { done: 0 }; }
}
function setProg(p) {
  try { localStorage.setItem(KEY, JSON.stringify({ done: Math.max(0, Math.min(MISSIONS.length, Math.floor(Number(p.done) || 0))) })); }
  catch (e) { /* хранилище может быть недоступно */ }
}
// динамика: укомплектованность взвода переходит из боя в бой
const KEY2 = 'stepCampState';
function cst() { try { const q = JSON.parse(localStorage.getItem(KEY2) || '{}'); return { str: Math.max(0.5, Math.min(1.2, Number(q.str) || 1)), vet: Math.max(0, Number(q.vet) || 0), pows: Math.max(0, Number(q.pows) || 0), vLost: Math.max(0, Number(q.vLost) || 0), last: String(q.last || '') }; } catch (e) { return { str: 1, vet: 0, pows: 0, vLost: 0, last: '' }; } }
function setCst(q) { try { localStorage.setItem(KEY2, JSON.stringify(q)); } catch (e) { /* хранилище может быть недоступно */ } }
function activeIndex() {
  const i = S.campaign;
  return Number.isInteger(i) && i >= 0 && i < MISSIONS.length ? i : null;
}
function persistSettings() {
  try { localStorage.setItem('stepSniper', JSON.stringify(S)); } catch (e) { /* хранилище может быть недоступно */ }
}
function launch(i) {
  const p = prog();
  if (!Number.isInteger(i) || i < 0 || i >= MISSIONS.length || i > p.done) return;
  const m = MISSIONS[i];
  const c = cst(); if (i === 0) { c.str = 1; c.vet = 0; c.pows = 0; c.vLost = 0; c.last = ''; setCst(c); }
  S.ops = null; S.opsWx = null;
  Object.assign(S, m.cfg, { gmode: 'battle', side: 'h', campaign: i, autostart: true, map: m.cfg.map || 'field' });
  S.nH = Math.max(8, Math.round(m.cfg.nH * c.str));
  S.campVet = i === 0 ? 0 : Math.min(Math.round(S.nH * 0.4), c.vet);
  persistSettings();
  location.reload();
}
let sel = null;
function render() {
  const box = $('mCamp'); if (!box) return;
  const p = prog(); while (box.firstChild) box.removeChild(box.firstChild);
  MISSIONS.forEach((m, i) => {
    const b = document.createElement('button'); b.type = 'button';
    const open = i <= p.done, done = i < p.done;
    b.className = 'chip' + (sel === i ? ' on' : '') + (open ? '' : ' lock');
    b.textContent = (done ? '✔ ' : open ? '' : '🔒 ') + (i + 1) + '. ' + m.title;
    b.disabled = !open;
    b.addEventListener('click', () => { sel = i; render(); });
    box.appendChild(b);
  });
  const note = $('mCampNote'); if (!note) return;
  while (note.firstChild) note.removeChild(note.firstChild);
  if (sel != null && sel <= p.done && MISSIONS[sel]) {
    const m = MISSIONS[sel], heading = document.createElement('b');
    heading.textContent = (sel + 1) + '. ' + m.title;
    note.appendChild(heading); note.appendChild(document.createTextNode(' — ' + m.brief));
    if (sel > 0) { const c = cst(), st = document.createElement('div'); st.className = 'campState'; st.textContent = 'Взвод: ' + Math.round(m.cfg.nH * c.str) + ' бойцов (укомплектованность ' + Math.round(c.str * 100) + '%)' + (c.vet ? ', ветеранов боёв: ' + c.vet : '') + (c.pows ? ', пленных взято: ' + c.pows : '') + (c.vLost ? ', потеряно машин: ' + c.vLost : '') + (c.last ? '. ' + c.last : ''); note.appendChild(st); }
    const go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.style.marginTop = '8px'; go.textContent = 'Начать миссию';
    go.addEventListener('click', () => launch(sel)); note.appendChild(document.createElement('br')); note.appendChild(go);
  } else {
    const i = activeIndex();
    note.textContent = i != null
      ? 'Сейчас: миссия ' + (i + 1) + ' «' + MISSIONS[i].title + '». Выберите миссию, чтобы начать её заново или сыграть другую.'
      : 'Пройдено миссий: ' + p.done + ' из ' + MISSIONS.length + '. Выберите миссию.';
  }
}
window.CAMPAIGN = {
  missions: MISSIONS, launch,
  current() { const i = activeIndex(); return i == null ? null : MISSIONS[i]; },
  onEnd(win, r) {
    const i = activeIndex(); if (i == null) return;
    const p = prog();
    if (r) { const c = cst(), surv = Math.max(0, Math.min(1, r.alive / Math.max(1, r.n0)));
      // выжившие + пополнение (+20%) + пленные дают сведения и трофеи; после поражения — остатки отходят и доукомплектуются хуже
      c.str = win ? Math.max(0.55, Math.min(1.2, c.str * (0.45 + 0.55 * surv) + 0.2 + Math.min(0.1, r.pows * 0.02))) : Math.max(0.5, c.str * 0.85);
      c.vet = Math.max(0, r.alive - 1); c.pows += r.pows; c.vLost += r.vLost;
      c.last = 'Прошлый бой: выжило ' + r.alive + ' из ' + r.n0 + (r.pows ? ', пленных ' + r.pows : '') + (r.vLost ? ', потеряно машин ' + r.vLost : '');
      setCst(c);
      const ep0 = $('endP'); if (ep0) { const q = document.createElement('div'); q.className = 'outro'; q.textContent = c.last + '. Следующий бой взвод начнёт с укомплектованностью ' + Math.round(c.str * 100) + '%.'; ep0.appendChild(q); } }
    if (win && i + 1 > p.done) { p.done = i + 1; setProg(p); }
    const nx = $('endNext');
    if (nx) { nx.hidden = !(win && i + 1 < MISSIONS.length); nx.textContent = 'Миссия ' + (i + 2) + ' →'; }
    const ep = $('endP');
    if (ep && win && MISSIONS[i].outro) { const q = document.createElement('div'); q.className = 'outro'; q.textContent = MISSIONS[i].outro; ep.appendChild(q); }
    render();
  },
};
const nx = $('endNext');
if (nx) nx.addEventListener('click', () => { const i = activeIndex(); if (i != null) launch(i + 1); });
if (S.campaign != null && activeIndex() == null) { S.campaign = null; persistSettings(); }
render();
})();

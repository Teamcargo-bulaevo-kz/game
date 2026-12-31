/* Меню «Спецоперации»: выбор задания, сложности и снаряжения, звёзды */
(function () {
'use strict';
const SS = window.SS; if (!SS) return;
const S = SS.S, $ = (id) => document.getElementById(id), KEY = 'stepSniperOps';
const DIFF = ['Обычная', 'Сложная', 'Предельная'];
function load() { let p = null; try { p = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* пусто */ } p = p && typeof p === 'object' ? p : {}; return { id: p.id || 'ambush', diff: Math.max(0, Math.min(2, p.diff | 0)), role: p.role && typeof p.role === 'object' ? p.role : {}, st: p.st && typeof p.st === 'object' ? p.st : {}, cond: p.cond || 'std', ch: p.ch && typeof p.ch === 'object' ? p.ch : {}, run: p.run && Array.isArray(p.run.seq) && p.run.i < p.run.seq.length ? p.run : null, rb: Array.isArray(p.rb) ? p.rb : [] }; }
function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* хранилище может быть недоступно */ } }
const persist = () => { try { localStorage.setItem('stepSniper', JSON.stringify(S)); } catch (e) { /* пусто */ } };
function chips(box, items, cur, cb) {
  while (box.firstChild) box.removeChild(box.firstChild);
  for (const [id, label] of items) { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (id === cur ? ' on' : ''); b.textContent = label; b.addEventListener('click', () => cb(id)); box.appendChild(b); }
}
const stars = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
function launch(cfg) {
  const night = !!SS.WEATHER[S.weather].night;
  if (!S.opsWx) S.opsWx = S.weather;
  const d = SS.HOOK.ops[cfg.id] || {};
  if (cfg.cond === 'wx') S.weather = d.night ? 'dark' : d.wx ? 'rain' : 'fog';
  else if (d.night) { if (!night || S.weather === 'dark') S.weather = 'night'; } else if (d.wx) S.weather = d.wx; else if (night || S.weather === 'fog') S.weather = 'clear';
  S.mplay = false; S.campaign = null; S.gmode = 'battle'; S.ops = cfg;
  if (SS.MAPM === 'battle' && SS.HOOK.startBattle && window.__game) { SS.setWeather(S.weather); persist(); $('endScr').hidden = true; window.__game.startGame(true); return; }
  S.autostart = true; persist(); location.reload();
}
// «Боевой выход»: три случайных задания подряд, потери переходят дальше, между заданиями — выбор помощи
function runGo() {
  const p = load(), R = p.run, OPS = SS.HOOK.ops; if (!R || !OPS[R.seq[R.i]]) return; const id = R.seq[R.i], d = OPS[id];
  launch({ id, diff: Math.min(2, R.diff + (R.i === R.seq.length - 1 ? 1 : 0)), role: d.roles[p.role[id]] ? p.role[id] : Object.keys(d.roles)[0], cond: 'std', run: { i: R.i, n: R.seq.length, lost: R.lost, sup: R.help === 'sup', intel: R.help === 'intel' } });
}
function runNew() {
  const p = load(), a = Object.keys(SS.HOOK.ops), seq = []; while (seq.length < 3 && a.length) seq.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]);
  p.run = { seq, i: 0, diff: p.diff, lost: 0, stars: 0, help: '' }; save(p); runGo();
}
function runEnd(p, n, x) {   // итог задания выхода: дальше, конец или провал
  const R = p.run, ep = $('endP'), OPS = SS.HOOK.ops; if (!R || !ep) return;
  const q = document.createElement('div'), btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sbtn'; b.textContent = t; b.addEventListener('click', () => { if (b.disabled) return; q.querySelectorAll('button').forEach((z) => { z.disabled = true; }); f(); }); return b; };
  q.className = 'outro runbox';
  if (!x.win) { q.textContent = 'Боевой выход окончен на задании ' + (R.i + 1) + ' из ' + R.seq.length + '. Звёзд: ' + R.stars + '. '; p.run = null; q.appendChild(btn('Новый выход', runNew)); ep.prepend(q); return; }
  R.stars += n; R.lost += x.lost; R.i++;
  if (R.i >= R.seq.length) {
    const old = p.rb[R.diff] | 0; p.rb = [0, 1, 2].map((k) => p.rb[k] | 0); p.rb[R.diff] = Math.max(old, R.stars); p.run = null;
    q.textContent = 'Боевой выход завершён! Звёзд: ' + R.stars + ' из ' + R.seq.length * 3 + (R.stars > old ? ' — новый рекорд. ' : '. Рекорд: ' + old + '. '); q.appendChild(btn('Новый выход', runNew)); ep.prepend(q); return;
  }
  q.textContent = 'Дальше: «' + OPS[R.seq[R.i]].name + '» (' + (R.i + 1) + ' из ' + R.seq.length + ')' + (R.lost ? '. Не хватает бойцов: ' + R.lost : '. Группа в полном составе') + '. Выберите помощь:';
  const row = document.createElement('div'); row.className = 'rowbtns'; const pick = (h) => () => { const z = load(); if (!z.run) return; z.run.help = h; if (h === 'men') z.run.lost = Math.max(0, z.run.lost - 2); save(z); runGo(); };
  if (R.lost) row.appendChild(btn('Пополнение: +' + Math.min(2, R.lost), pick('men'))); row.appendChild(btn('Аптечки и гранаты', pick('sup'))); row.appendChild(btn('Разведданные', pick('intel'))); q.appendChild(row); ep.prepend(q);
}
function render() {
  const pan = $('pOps'), OPS = SS.HOOK.ops; if (!pan || !OPS) return;
  if (!$('oList')) {
    pan.innerHTML = '<section><h3>Задание</h3><div id="oList" class="mladder"></div><p class="note" id="oNote"></p>' +
      '<div class="advrow" style="margin-top:10px"><div><h3>Сложность</h3><div id="oDiff" class="chips"></div></div><div><h3>Снаряжение</h3><div id="oRole" class="chips"></div></div><div><h3>Испытание</h3><div id="oCond" class="chips"></div></div></div>' +
      '<p class="note">★ — задание выполнено, ★★ — потери не больше 30%, ★★★ — <span id="oBon"></span>. Значки: ◆ — сделаны обе дополнительные задачи, ① — пройдено в одиночку, ☁ — в плохую погоду.</p><div class="rowbtns pgo"><button class="go" id="oGo" type="button">На задание</button></div></section>';
    $('oGo').addEventListener('click', () => { if (load().id === 'run') { runNew(); return; } const p = load(), d = OPS[p.id] || OPS.ambush; launch({ id: OPS[p.id] ? p.id : 'ambush', diff: p.diff, role: d.roles[p.role[p.id]] ? p.role[p.id] : Object.keys(d.roles)[0], cond: p.cond === 'solo' && d.art && !d.call ? 'std' : p.cond }); });
  }
  const p = load(), isR = p.id === 'run'; if (!OPS[p.id] && !isR) p.id = 'ambush'; const d = OPS[p.id] || OPS.ambush, set = (f) => { const q = load(); f(q); save(q); render(); };
  const L = $('oList'); while (L.firstChild) L.removeChild(L.firstChild);
  Object.keys(OPS).forEach((id, i) => {
    const b = document.createElement('button'), st = p.st[id] || []; b.type = 'button'; const best = Math.max(0, ...[0, 1, 2].map((k) => st[k] | 0));
    b.className = 'mlv' + (id === p.id ? ' on' : '') + (best ? ' done' : ''); b.innerHTML = '<span class="n">' + (i + 1) + '</span><span class="t"></span><span class="s">' + '★'.repeat(best) + '<i>' + '★'.repeat(3 - best) + '</i></span>'; b.children[1].textContent = OPS[id].name; { const c = p.ch[id] || {}, m = (c.side ? '◆' : '') + (c.solo ? '①' : '') + (c.wx ? '☁' : ''); if (m) { const e = document.createElement('span'); e.style.cssText = 'color:#f2c94c;font-size:12px;letter-spacing:2px'; e.textContent = m; b.appendChild(e); } }
    b.addEventListener('click', () => set((q) => { q.id = id; })); L.appendChild(b);
  });
  {
    const b = document.createElement('button'), best = Math.max(0, ...[0, 1, 2].map((k) => p.rb[k] | 0)); b.type = 'button'; b.className = 'mlv' + (isR ? ' on' : '') + (best ? ' done' : '');
    b.innerHTML = '<span class="n">⛓</span><span class="t">Боевой выход</span><span class="s"></span>'; b.children[2].textContent = best ? '★ ' + best + '/9' : 'три подряд'; b.addEventListener('click', () => set((q) => { q.id = 'run'; })); L.appendChild(b);
  }
  for (const k of ['oRole', 'oCond']) $(k).parentNode.hidden = isR; { const pn = pan.querySelectorAll('p.note'); if (pn[1]) pn[1].hidden = isR; }
  { let c = $('oCont'); if (!c) { c = document.createElement('button'); c.id = 'oCont'; c.type = 'button'; c.className = 'sbtn'; c.addEventListener('click', runGo); $('oGo').parentNode.appendChild(c); } c.hidden = !(isR && p.run); if (p.run) c.textContent = 'Продолжить: ' + (p.run.i + 1) + ' из ' + p.run.seq.length + ' «' + (OPS[p.run.seq[p.run.i]] || d).name + '»'; }
  $('oGo').textContent = isR ? 'Начать выход' : 'На задание';
  if (isR) {
    $('oNote').textContent = 'Три случайных задания подряд, последнее — на ступень сложнее. Погибшие в группу не возвращаются. После каждого задания выбираете помощь: пополнение, аптечки с гранатами или разведданные. Проиграли — выход окончен.';
    chips($('oDiff'), DIFF.map((n, i) => [i, n + (p.rb[i] ? ' ★' + p.rb[i] : '')]), p.diff, (v) => set((q) => { q.diff = v; })); return;
  }
  $('oNote').textContent = d.note; $('oBon').textContent = d.bonusT;
  const st = p.st[p.id] || []; chips($('oDiff'), DIFF.map((n, i) => [i, n + (st[i] ? ' ' + stars(st[i]) : '')]), p.diff, (v) => set((q) => { q.diff = v; }));
  chips($('oRole'), Object.keys(d.roles).map((k) => [k, d.roles[k].n]), d.roles[p.role[p.id]] ? p.role[p.id] : Object.keys(d.roles)[0], (v) => set((q) => { q.role[q.id] = v; }));
  const cl = [['std', 'Обычное']]; if (p.id !== 'storm') cl.push(['solo', 'В одиночку']); cl.push(['wx', d.night ? 'Кромешная тьма' : d.wx ? 'Ливень' : 'Туман']);
  chips($('oCond'), cl, cl.some((c) => c[0] === p.cond) ? p.cond : 'std', (v) => set((q) => { q.cond = v; }));
}
window.OPSUI = { render, launch, load, finish(id, diff, n, x) { const p = load(); if (x && x.run && p.run && p.run.i === x.run.i) { runEnd(p, n, x); save(p); if (!n) { render(); return; } } if (!n) return; if (x) { const c = p.ch[id] = p.ch[id] || {}; if (x.side) c.side = 1; if (x.cond === 'solo') c.solo = 1; if (x.cond === 'wx') c.wx = 1; } const a = Array.isArray(p.st[id]) ? p.st[id] : []; a[diff] = Math.max(a[diff] | 0, n); p.st[id] = [0, 1, 2].map((k) => a[k] | 0); save(p); render(); } };
render();
})();

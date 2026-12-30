/* Меню «Спецоперации»: выбор задания, сложности и снаряжения, звёзды */
(function () {
'use strict';
const SS = window.SS; if (!SS) return;
const S = SS.S, $ = (id) => document.getElementById(id), KEY = 'stepSniperOps';
const DIFF = ['Обычная', 'Сложная', 'Предельная'];
function load() { let p = null; try { p = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* пусто */ } p = p && typeof p === 'object' ? p : {}; return { id: p.id || 'ambush', diff: Math.max(0, Math.min(2, p.diff | 0)), role: p.role && typeof p.role === 'object' ? p.role : {}, st: p.st && typeof p.st === 'object' ? p.st : {}, cond: p.cond || 'std', ch: p.ch && typeof p.ch === 'object' ? p.ch : {} }; }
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
function render() {
  const pan = $('pOps'), OPS = SS.HOOK.ops; if (!pan || !OPS) return;
  if (!$('oList')) {
    pan.innerHTML = '<section><h3>Задание</h3><div id="oList" class="mladder"></div><p class="note" id="oNote"></p>' +
      '<div class="advrow" style="margin-top:10px"><div><h3>Сложность</h3><div id="oDiff" class="chips"></div></div><div><h3>Снаряжение</h3><div id="oRole" class="chips"></div></div><div><h3>Испытание</h3><div id="oCond" class="chips"></div></div></div>' +
      '<p class="note">★ — задание выполнено, ★★ — потери не больше 30%, ★★★ — <span id="oBon"></span>. Значки: ◆ — сделаны обе дополнительные задачи, ① — пройдено в одиночку, ☁ — в плохую погоду.</p><div class="rowbtns pgo"><button class="go" id="oGo" type="button">На задание</button></div></section>';
    $('oGo').addEventListener('click', () => { const p = load(), d = OPS[p.id] || OPS.ambush; launch({ id: OPS[p.id] ? p.id : 'ambush', diff: p.diff, role: d.roles[p.role[p.id]] ? p.role[p.id] : Object.keys(d.roles)[0], cond: p.cond === 'solo' && d.art && !d.call ? 'std' : p.cond }); });
  }
  const p = load(); if (!OPS[p.id]) p.id = 'ambush'; const d = OPS[p.id], set = (f) => { const q = load(); f(q); save(q); render(); };
  const L = $('oList'); while (L.firstChild) L.removeChild(L.firstChild);
  Object.keys(OPS).forEach((id, i) => {
    const b = document.createElement('button'), st = p.st[id] || []; b.type = 'button'; const best = Math.max(0, ...[0, 1, 2].map((k) => st[k] | 0));
    b.className = 'mlv' + (id === p.id ? ' on' : '') + (best ? ' done' : ''); b.innerHTML = '<span class="n">' + (i + 1) + '</span><span class="t"></span><span class="s">' + '★'.repeat(best) + '<i>' + '★'.repeat(3 - best) + '</i></span>'; b.children[1].textContent = OPS[id].name; { const c = p.ch[id] || {}, m = (c.side ? '◆' : '') + (c.solo ? '①' : '') + (c.wx ? '☁' : ''); if (m) { const e = document.createElement('span'); e.style.cssText = 'color:#f2c94c;font-size:12px;letter-spacing:2px'; e.textContent = m; b.appendChild(e); } }
    b.addEventListener('click', () => set((q) => { q.id = id; })); L.appendChild(b);
  });
  $('oNote').textContent = d.note; $('oBon').textContent = d.bonusT;
  const st = p.st[p.id] || []; chips($('oDiff'), DIFF.map((n, i) => [i, n + (st[i] ? ' ' + stars(st[i]) : '')]), p.diff, (v) => set((q) => { q.diff = v; }));
  chips($('oRole'), Object.keys(d.roles).map((k) => [k, d.roles[k].n]), d.roles[p.role[p.id]] ? p.role[p.id] : Object.keys(d.roles)[0], (v) => set((q) => { q.role[q.id] = v; }));
  const cl = [['std', 'Обычное']]; if (p.id !== 'storm') cl.push(['solo', 'В одиночку']); cl.push(['wx', d.night ? 'Кромешная тьма' : d.wx ? 'Ливень' : 'Туман']);
  chips($('oCond'), cl, cl.some((c) => c[0] === p.cond) ? p.cond : 'std', (v) => set((q) => { q.cond = v; }));
}
window.OPSUI = { render, launch, load, finish(id, diff, n, x) { const p = load(); if (!n) return; if (x) { const c = p.ch[id] = p.ch[id] || {}; if (x.side) c.side = 1; if (x.cond === 'solo') c.solo = 1; if (x.cond === 'wx') c.wx = 1; } const a = Array.isArray(p.st[id]) ? p.st[id] : []; a[diff] = Math.max(a[diff] | 0, n); p.st[id] = [0, 1, 2].map((k) => a[k] | 0); save(p); render(); } };
render();
})();

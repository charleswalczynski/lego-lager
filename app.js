'use strict';
const VERSION = '3.27';
const API = 'https://rebrickable.com/api/v3/lego';
const DEFAULT_SHEET = '';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => Number(n || 0).toLocaleString('de-DE');
const safeUrl = u => (typeof u === 'string' && u.startsWith('https://')) ? u : '';
const CN={"Black":"Schwarz","White":"Weiß","Red":"Rot","Blue":"Blau","Yellow":"Gelb","Green":"Grün","Bright Green":"Hellgrün","Light Bluish Gray":"Hellgrau","Dark Bluish Gray":"Dunkelgrau","Light Gray":"Altgrau hell","Dark Gray":"Altgrau dunkel","Tan":"Beige","Dark Tan":"Dunkelbeige","Reddish Brown":"Rotbraun","Brown":"Braun (alt)","Dark Brown":"Dunkelbraun","Orange":"Orange","Lime":"Limette","Dark Red":"Dunkelrot","Dark Blue":"Dunkelblau","Medium Blue":"Mittelblau","Medium Azure":"Azur","Dark Azure":"Dunkelazur","Sand Green":"Sandgrün","Sand Blue":"Sandblau","Dark Green":"Dunkelgrün","Olive Green":"Olivgrün","Pearl Gold":"Perlgold","Flat Silver":"Silber","Medium Nougat":"Nougat","Light Nougat":"Hautfarbe hell","Nougat":"Nougat hell","Bright Pink":"Hellpink","Dark Pink":"Pink","Magenta":"Magenta","Medium Lavender":"Lavendel","Dark Purple":"Dunkellila","Coral":"Koralle","Bright Light Orange":"Hellorange","Bright Light Yellow":"Hellgelb","Dark Orange":"Dunkelorange","Trans-Clear":"Transparent","Trans-Red":"Trans-Rot","Trans-Light Blue":"Trans-Hellblau","Trans-Yellow":"Trans-Gelb","Trans-Black":"Trans-Schwarz","Trans-Neon Green":"Trans-Neongrün","Trans-Orange":"Trans-Orange","Trans-Dark Blue":"Trans-Dunkelblau","Trans-Green":"Trans-Grün","Chrome Gold":"Chromgold","Chrome Silver":"Chromsilber","Pearl Dark Gray":"Perlgrau dunkel","Metallic Silver":"Metallic-Silber"};
const cn = c => CN[c] ? `<span title="${esc(c)}">${CN[c]}</span>` : esc(c);
const cnLong = c => CN[c] ? `${CN[c]} <span class="mut">(${esc(c)})</span>` : esc(c);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Speicher (IndexedDB) ---------- */
const idb = (() => {
  let dbp;
  const open = () => dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('lego-lager', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction('kv', mode), req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return { get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
})();

const S = { settings: { key: '', sheetId: DEFAULT_SHEET, scriptUrl: '', token: '' }, locs: { map: {}, labels: {}, boxes: {}, rows: 0, updated: null }, sets: {}, blColors: null, scan: { items: {}, last: 0 }, slots: {}, review: { res: {}, photos: {}, refs: {}, prepared: null }, moves: [], wave: { done: [], at: null }, meta: { changes: 0, changedAt: null, lastBackup: null }, themes: null };
const saveT = {};
function save(k, quiet) {
  if (k === 'sets' && !quiet) { S.meta.changes = (S.meta.changes || 0) + 1; S.meta.changedAt = new Date().toISOString(); save('meta'); }
  clearTimeout(saveT[k]); saveT[k] = setTimeout(() => idb.set(k, S[k]).catch(() => toast('Speichern fehlgeschlagen')), 250); }

let hideDone = true, busy = null, armed = null, query = '', addOpen = false, printNew = true;
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2600); };

/* ---------- Teilenummern & Standorte ---------- */
const norm = p => String(p || '').toLowerCase().replace(/\s+/g, '');
function keysFor(it) {
  const ks = [norm(it.part), ...(it.bl || []).map(norm)];
  const out = new Set(ks);
  for (const k of ks) {
    const noPrint = k.replace(/(pr|pat|px|pb)\d+[a-z]*$/, '');
    out.add(noPrint);
    out.add(noPrint.replace(/[a-z]+$/, ''));
  }
  return [...out].filter(Boolean);
}
/* Teilevarianten (andere Form / Alternative) aus Rebrickable – siehe tools/build_variants.py */
let VAR = new Map(), VGROUPS = [];
function useVariants(j) { if (!j || !j.groups) return; VGROUPS = j.groups; VAR = new Map(); j.groups.forEach((g, i) => g.forEach(p => VAR.set(norm(p), i))); }
async function loadVariants() {
  try { useVariants(await idb.get('variants')); } catch (e) {}
  if (!navigator.onLine) return;
  try { const r = await fetch('variants.json', { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); useVariants(j); await idb.set('variants', j); } } catch (e) {}
}
const variantsOf = k => { const i = VAR.get(norm(k)); return i == null ? [] : VGROUPS[i].map(norm).filter(x => x !== norm(k)); };

/* Bedruckt = Rebrickable-Nummer mit Aufdruck-Endung (pr0197, pat12, px3). Liegt meist nicht bei der Grundform. */
const PRINT_RE = /(pr|pat|px)\d+[a-z]*$/;
function locate(it) {
  if (it.kind === 'fig') return { boxes: [], fig: true };
  const ks = keysFor(it), exact = new Set([norm(it.part), ...(it.bl || []).map(norm)]);
  for (const k of ks) if (exact.has(k)) { const b = S.locs.map[k]; if (b && b.length) return { boxes: b }; }
  let hit = null;
  for (const k of ks) { const b = S.locs.map[k]; if (b && b.length) { hit = { boxes: b, fuzzy: true }; break; } }
  if (!hit) for (const k of ks) { for (const v of variantsOf(k)) { const b = S.locs.map[v]; if (b && b.length) { hit = { boxes: b, fuzzy: true, via: v }; break; } } if (hit) break; }
  /* Bedrucktes Teil, das nicht selbst in der Tabelle steht: liegt bei der Grundform, deutlich als bedruckt markieren */
  if (hit && PRINT_RE.test(norm(it.part))) { hit.printed = true; delete hit.fuzzy; }
  return hit || { boxes: [] };
}
const PRT = '<span class="prt">⚠ bedruckt – genau aufs Bild schauen</span>';
const boxSort = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true });

function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function loadLocs() {
  let rows, src;
  if (S.settings.scriptUrl && S.settings.token) {
    rows = (await gs({ action: 'read' })).rows; src = 'Skript';
  } else {
    const id = S.settings.sheetId.trim();
    if (!id) throw new Error('Bitte die ID der Google-Tabelle eintragen.');
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent('Kästchen')}`;
    let res;
    try { res = await fetch(url, { cache: 'no-store' }); } catch (e) { throw new Error('Tabelle nicht erreichbar. Bist du online, und ist die Tabelle per Link lesbar?'); }
    if (!res.ok) throw new Error('Tabelle nicht lesbar (' + res.status + '). Freigabe „Jeder mit dem Link“ prüfen.');
    const txt = await res.text();
    if (txt.trim().startsWith('<')) throw new Error('Tabelle nicht freigegeben. Bitte „Jeder mit dem Link: Betrachter“ einstellen.');
    rows = parseCSV(txt).slice(1); src = 'Link';
  }
  const map = {}, labels = {}, boxes = {};
  let n = 0;
  for (const r of rows) {
    const box = String(r[0] || '').trim();
    if (!box || /^beispiel$/i.test(box)) continue;
    const raw = String(r[1] || '').trim();
    boxes[box] = { parts: raw, name: String(r[2] || '').trim(), note: String(r[3] || '').trim() };
    const parts = raw.split(/[,;\/\s]+/).map(norm).filter(Boolean);
    if (r[2]) labels[box] = String(r[2]).trim();
    for (const p of parts) { (map[p] ??= []); if (!map[p].includes(box)) map[p].push(box); n++; }
  }
  for (const k in map) map[k].sort(boxSort);
  S.locs = { map, labels, boxes, rows: n, updated: new Date().toISOString(), src };
  reapplyMoves(); n = S.locs.rows;
  save('locs');
  return n;
}

/* ---------- Rebrickable ---------- */
async function api(path) {
  if (!S.settings.key) throw new Error('Bitte zuerst den Rebrickable-API-Schlüssel in den Einstellungen eintragen.');
  const url = (path.startsWith('http') ? path : API + path);
  const u = new URL(url); u.searchParams.set('key', S.settings.key);
  for (let attempt = 0; attempt < 4; attempt++) {
    let r;
    try { r = await fetch(u.toString()); } catch (e) { throw new Error('Rebrickable nicht erreichbar. Bist du online?'); }
    if (r.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    if (r.status === 401 || r.status === 403) throw new Error('API-Schlüssel ungültig.');
    if (r.status === 404) throw new Error('Nicht gefunden.');
    if (!r.ok) throw new Error('Rebrickable-Fehler ' + r.status);
    return r.json();
  }
  throw new Error('Rebrickable bremst gerade, bitte gleich nochmal.');
}
async function apiAll(path) {
  let out = [], next = path;
  while (next) { const j = await api(next); out = out.concat(j.results || []); next = j.next; if (next) await sleep(1100); }
  return out;
}
const bagNo = b => { const m = /^A(\d+)$/i.exec(String(b || '').trim()); return m ? +m[1] : 0; };
const nextBag = () => 'A' + (Math.max(0, ...Object.values(S.sets).map(s => bagNo(s.bag))) + 1);
function assignBags() {
  let n = 0;
  for (const s of Object.values(S.sets).sort((a, b) => String(a.added).localeCompare(String(b.added)) || a.num.localeCompare(b.num))) if (!bagNo(s.bag)) { s.bag = nextBag(); n++; }
  if (n) save('sets');
  return n;
}
const setNum = s => { s = String(s).trim().toLowerCase(); return /-\d+$/.test(s) ? s : s + '-1'; };

async function addSet(raw, bulk) {
  const num = setNum(raw);
  if (S.sets[num]) { if (!bulk) location.hash = '#set/' + encodeURIComponent(num); return true; }
  busy = (bulk ? bulk + ' · ' : '') + 'Lade Set ' + num + ' …'; render();
  try {
    const info = await api(`/sets/${encodeURIComponent(num)}/`);
    await sleep(1100);
    const parts = await apiAll(`/sets/${encodeURIComponent(num)}/parts/?page_size=1000`);
    await sleep(1100);
    let figs = [];
    try { figs = await apiAll(`/sets/${encodeURIComponent(num)}/minifigs/?page_size=1000`); } catch (e) { figs = []; }
    const m = new Map();
    for (const p of parts) {
      if (p.is_spare) continue;
      const id = p.part.part_num + '|' + p.color.id;
      const ex = m.get(id);
      if (ex) { ex.qty += p.quantity; continue; }
      m.set(id, {
        id, kind: 'part', part: p.part.part_num, name: p.part.name, img: safeUrl(p.part.part_img_url),
        color: p.color.name, colorId: p.color.id, rgb: /^[0-9a-f]{6}$/i.test(p.color.rgb || '') ? p.color.rgb : 'cccccc',
        bl: (p.part.external_ids && p.part.external_ids.BrickLink) || [],
        blColor: p.color.external_ids && p.color.external_ids.BrickLink && p.color.external_ids.BrickLink.ext_ids ? p.color.external_ids.BrickLink.ext_ids[0] : null,
        qty: p.quantity, found: 0, done: false
      });
    }
    for (const f of figs) m.set('fig|' + f.set_num, { id: 'fig|' + f.set_num, kind: 'fig', part: f.set_num, name: f.set_name, img: safeUrl(f.set_img_url), color: 'Minifigur', colorId: null, rgb: 'ffd500', bl: [], blColor: null, qty: f.quantity, found: 0, done: false });
    S.sets[num] = { num, name: info.name, year: info.year, img: safeUrl(info.set_img_url), items: [...m.values()], added: new Date().toISOString(), bagged: false, bag: nextBag() };
    try { applyTheme(S.sets[num], info.theme_id, await themeMap()); } catch (e) {}
    save('sets');
    busy = (bulk ? bulk + ' · ' : '') + 'Bilder für ' + info.name + ' …'; render();
    await cacheImages(S.sets[num]);
    if (bulk) return true;
    busy = null;
    toast(`${info.name}: ${fmt(m.size)} Positionen, offline bereit`);
    location.hash = '#set/' + encodeURIComponent(num);
  } catch (e) { if (bulk) throw e; busy = null; toast(e.message); }
  render();
}
async function importSets(text) {
  const all = [...new Set((String(text).match(/\b\d{3,7}-\d{1,2}\b/g) || []).map(setNum))];
  const nums = all.filter(n => !S.sets[n]), skipped = all.length - nums.length;
  if (!all.length) { toast('Keine Set-Nummern in der Datei gefunden'); return; }
  if (!nums.length) { toast(`Alle ${all.length} Sets sind schon vorhanden, nichts importiert`); return; }
  const failed = [];
  for (let i = 0; i < nums.length; i++) {
    try { await addSet(nums[i], `Set ${i + 1} von ${nums.length}`); }
    catch (e) { failed.push(nums[i] + ' (' + e.message + ')'); if (/Schlüssel|online/i.test(e.message)) break; }
    await sleep(1100);
  }
  busy = null; render();
  const sk = skipped ? `, ${skipped} schon vorhanden (übersprungen)` : '';
  toast(failed.length ? `Fertig, ${failed.length} nicht geladen: ${failed.slice(0, 3).join(', ')}${sk}` : `${nums.length} neue Sets geladen${sk}`);
}
async function cacheImages(set) {
  const urls = [set.img, ...set.items.map(i => i.img)].filter(Boolean);
  let done = 0;
  const work = async () => {
    while (urls.length) {
      const u = urls.shift();
      try { await fetch(u, { mode: 'no-cors' }); } catch (e) {}
      done++;
      const p = $('#prog'); if (p) p.textContent = `Bilder ${done} geladen …`;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
}

/* ---------- Themen (Star Wars, Minecraft …) von Rebrickable, einmal laden, dann offline ---------- */
let themesRunning = false;
async function themeMap() {
  if (S.themes && S.themes.list && Date.now() - Date.parse(S.themes.at || 0) < 30 * 86400e3) return S.themes.list;
  const list = {};
  for (const t of await apiAll('/themes/?page_size=1000')) list[t.id] = { n: t.name, p: t.parent_id || null };
  S.themes = { list, at: new Date().toISOString() }; save('themes');
  return list;
}
function applyTheme(s, id, list) {
  let t = list[id], root = t, steps = 0;
  while (root && root.p && list[root.p] && steps++ < 20) root = list[root.p];
  s.themeId = id; s.theme = root ? root.n : ''; s.subtheme = t && root && t !== root ? t.n : '';
}
/* Im Hintergrund: Sets ohne Thema nachtragen (eine Anfrage je Set, Rebrickable erlaubt ~1/s) */
async function loadThemes() {
  if (themesRunning || !navigator.onLine || !S.settings.key) return;
  const todo = Object.values(S.sets).filter(s => !s.theme && !s.themeTried);
  if (!todo.length) return;
  themesRunning = true;
  let n = 0;
  try {
    const list = await themeMap();
    for (const s of todo) {
      while (busy) await sleep(3000);
      await sleep(1100);
      try { const info = await api(`/sets/${encodeURIComponent(s.num)}/`); applyTheme(s, info.theme_id, list); }
      catch (e) { if (/Schlüssel|online/i.test(e.message)) break; s.themeTried = true; }
      save('sets', true); n++;
    }
  } catch (e) {} finally { themesRunning = false; }
  if (n) save('sets'); // zählt als eine Änderung, damit die Themen mit in die Sicherung kommen
  const ae = document.activeElement;
  if (route().v === 'sets' && !(ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) render();
}

/* ---------- Rechnen ---------- */
const tot = s => s.items.reduce((a, i) => a + i.qty, 0);
const fnd = s => s.items.reduce((a, i) => a + Math.min(i.found, i.qty), 0);
const missing = s => s.items.filter(i => i.done && i.found < i.qty);
function status(s) {
  if (s.bagged) return 'eingebeutelt';
  if (s.items.every(i => i.done)) return missing(s).length ? 'fertig, Teile fehlen' : 'komplett';
  return fnd(s) || s.items.some(i => i.done) ? 'in Arbeit' : 'offen';
}

/* ✓ lange drücken: weniger gefunden → Anzahl einstellen, Rest auf die Einkaufsliste oder später suchen.
   Ergebnis: { m: 'all' | 'shop' | 'later', n } oder null */
function askDone(it, where) {
  let n = it.found >= it.qty ? Math.max(0, it.qty - 1) : it.found;
  const t0 = Date.now();
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'modal';
    const paint = () => {
      const miss = it.qty - n;
      d.innerHTML = `<div class="mbox"><h3>Wie viele gefunden?</h3><p>${esc(it.part)} ${cn(it.color)}${where ? ` · ${where}` : ''} – gebraucht <b>${it.qty}</b>.</p>
        <div class="cnt3"><button data-m="minus" aria-label="eins weniger" ${n <= 0 ? 'disabled' : ''}>−</button><b>${n}</b><button data-m="plus" aria-label="eins mehr" ${n >= it.qty ? 'disabled' : ''}>+</button></div>
        ${n < it.qty ? `<button class="pri wide" data-m="shop">${n} gefunden, ${miss} auf die Einkaufsliste</button>
        <button class="wide" data-m="later">${n} gefunden, Rest später suchen</button>` : `<button class="pri wide" data-m="all">Alle ${it.qty} vorhanden</button>`}
        <div class="row2"><button data-m="0">Abbrechen</button></div></div>`;
    };
    paint();
    d.addEventListener('click', e => {
      const b = e.target.closest('[data-m]'); if (!b) return; e.stopPropagation();
      if (Date.now() - t0 < 350) return; // Finger vom langen Drücken
      const m = b.dataset.m;
      if (m === 'minus' || m === 'plus') { n = Math.max(0, Math.min(it.qty, n + (m === 'plus' ? 1 : -1))); paint(); return; }
      d.remove(); res(m === '0' ? null : { m, n });
    });
    document.body.appendChild(d);
  });
}
/* Langes Drücken auf ✓ (ohne iOS-Menü). Kurzes Tippen bleibt ein normaler Klick. */
(() => {
  let tm = null, x0 = 0, y0 = 0, el = null;
  const stop = () => { clearTimeout(tm); tm = null; el = null; };
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-a="done"]'); if (!b || b.disabled) return;
    el = b; x0 = e.clientX; y0 = e.clientY;
    tm = setTimeout(() => { const t = el; stop(); if (!t || !t.isConnected) return; t._skip = Date.now() + 1500; t.dataset.long = '1'; t.click(); if (navigator.vibrate) navigator.vibrate(15); }, 550);
  });
  document.addEventListener('pointermove', e => { if (tm && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  for (const t of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(t, () => { if (tm) stop(); }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest('[data-a="done"]')) e.preventDefault(); });
})();

/* ---------- Ansichten ---------- */
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('set/')) return { v: 'set', id: h.slice(4) };
  if (h.startsWith('print/')) return { v: 'print', id: h.slice(6) };
  if (h.startsWith('scan/')) return { v: 'scanitem', id: h.slice(5) };
  if (h.startsWith('box/')) return { v: 'box', id: h.slice(4) };
  if (h === 'box') return { v: 'boxes' };
  if (h === 'find') return { v: 'find' };
  if (h === 'plan') return { v: 'plan' };
  if (h === 'wave') return { v: 'wave' };
  if (h === 'ruler') return { v: 'ruler' };
  if (h === 'review') return { v: 'review' };
  if (h === 'colors') return { v: 'colors' };
  if (h.startsWith('separat/')) return { v: 'sepbulk', id: h.slice(8) };
  if (h.startsWith('slot/')) return { v: 'slot', id: h.slice(5) };
  if (h === 'scan') return { v: 'scan' };
  if (h === 'print') return { v: 'print' };
  if (h === 'shop' || h === 'settings' || h === 'sets') return { v: h };
  return { v: 'now' };
}
/* Rückgängig / Wiederholen fürs Einsortieren (gilt für diese Sitzung) */
const hist = { undo: [], redo: [] };
function histStep(from, to, useAfter) {
  const c = from.pop(); if (!c) return;
  if (c.multi) {
    for (const x of c.multi) { const t = S.sets[x.s] && S.sets[x.s].items[x.i]; if (t) { const v = useAfter ? x.after : x.before; t.found = v.found; t.done = v.done; } }
    to.push(c); save('sets'); render();
    toast(`${useAfter ? 'Wiederholt' : 'Rückgängig'}: ${c.label}`); return;
  }
  const s = S.sets[c.s], it = s && s.items[c.i];
  if (s && c.all) {
    c.all.forEach(x => { const t = s.items[x.i]; if (t) { const v = useAfter ? x.after : x.before; t.found = v.found; t.done = v.done; } });
    to.push(c); save('sets'); render();
    toast(`${useAfter ? 'Wiederholt' : 'Rückgängig'}: ${c.label}`); return;
  }
  if (!it) return histStep(from, to, useAfter);
  const st = useAfter ? c.after : c.before;
  it.found = st.found; it.done = st.done; to.push(c);
  save('sets'); render();
  toast(`${useAfter ? 'Wiederholt' : 'Rückgängig'}: ${c.label} → ${st.found}/${it.qty}`);
}
function undoBar(v) {
  const u = $('#undo'); if (!u) return;
  const show = (v === 'set' || v === 'box') && (hist.undo.length || hist.redo.length);
  u.hidden = !show; if (!show) return;
  u.querySelector('[data-a="undo"]').disabled = !hist.undo.length;
  u.querySelector('[data-a="redo"]').disabled = !hist.redo.length;
  u.querySelector('.ul').textContent = hist.undo.length ? hist.undo[hist.undo.length - 1].label : '';
}

function render() {
  const r = route();
  const tab = { set: 'sets', print: 'sets', box: 'box', boxes: 'box', slot: 'box', plan: 'box', wave: 'box', review: 'box', scanitem: 'scan', ruler: 'scan', shop: 'settings' }[r.v] || r.v;
  for (const t of ['now', 'sets', 'box', 'find', 'scan', 'settings']) { const e = $('#t-' + t); e.classList.toggle('on', tab === t); e.toggleAttribute('aria-current', tab === t); }
  $('#b-scan').textContent = Object.values(S.scan.items).filter(i => i.status !== 'gespeichert').length || '';
  const n = Object.keys(S.sets).length, set = r.v === 'set' ? S.sets[r.id] : null, it = r.v === 'scanitem' ? S.scan.items[r.id] : null;
  const back = { set: '#sets', box: String(lastFrom).startsWith('#set/') || lastFrom === '#find' ? lastFrom : ['', '#', '#now'].includes(lastFrom) ? '#now' : '#box', shop: '#settings', plan: '#box', wave: '#box', scanitem: '#scan', slot: '#box', colors: lastFrom && lastFrom !== '#colors' ? lastFrom : '#settings', review: lastFrom === '#settings' ? '#settings' : '#box', ruler: lastFrom && lastFrom !== '#ruler' ? lastFrom : '#scan', print: r.id ? '#set/' + encodeURIComponent(r.id) : '#sets' }[r.v];
  const bk = $('#back'); bk.hidden = !back; if (back) bk.href = back;
  $('#title').textContent = {
    now: 'Jetzt', sets: n ? `Sets (${n})` : 'Sets', set: set ? (set.bag ? 'Beutel ' + set.bag : set.num) : 'Set', box: 'Kästchen ' + r.id, boxes: 'Kästchen', find: 'Teil suchen',
    scan: 'Erfassen', scanitem: it ? 'Kästchen ' + it.box : 'Erfassen', shop: 'Einkauf', settings: 'Mehr', print: 'Etiketten', ruler: 'Lineal', review: 'Kästchen prüfen', colors: 'Farben', slot: 'Platz ' + r.id, plan: 'Plätze vorschlagen', wave: 'Durchgang'
  }[r.v];
  const m = $('#main');
  if (r.v === 'settings') m.innerHTML = vSettings();
  else if (r.v === 'scan') m.innerHTML = vScan();
  else if (r.v === 'scanitem') m.innerHTML = it ? vScanItem(it) : '<p class="empty">Eintrag nicht gefunden.</p>';
  else if (r.v === 'shop') m.innerHTML = vShop();
  else if (r.v === 'box') m.innerHTML = vBox(r.id);
  else if (r.v === 'boxes') m.innerHTML = vBoxes();
  else if (r.v === 'find') m.innerHTML = vFind();
  else if (r.v === 'plan') m.innerHTML = vPlan();
  else if (r.v === 'wave') m.innerHTML = vWave();
  else if (r.v === 'ruler') m.innerHTML = vRuler();
  else if (r.v === 'review') m.innerHTML = vReview();
  else if (r.v === 'colors') m.innerHTML = vColors();
  else if (r.v === 'slot') m.innerHTML = /^P\d+$/.test(r.id) ? vSlot(r.id) : '<p class="empty">Platz nicht gefunden.</p>';
  else if (r.v === 'print') m.innerHTML = vPrint(r.id);
  else if (r.v === 'set') m.innerHTML = set ? vSet(set) : '<p class="empty">Set nicht gefunden.</p>';
  else if (r.v === 'sets') m.innerHTML = vSets();
  else if (r.v === 'sepbulk') m.innerHTML = vSepBulk(r.id);
  else m.innerHTML = vNow();
  if (r.v === 'scan' || r.v === 'scanitem') fillPhotos();
  if (r.v === 'review') rvFill();
  if (r.v === 'find') fFillPhotos();
  document.body.dataset.v = r.v;
  document.body.classList.toggle('stepping', !!m.querySelector('.stbar'));
  { const d = m.querySelector('.stepdots .on'); if (d) d.parentNode.scrollLeft = d.offsetLeft - 60; }
  undoBar(r.v);
}
const img = (u, cls = '') => u ? `<img src="${esc(u)}" alt="" loading="lazy" class="${cls}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'kein Bild'}))">` : '<div class="ph">kein Bild</div>';

/* Mehrere Sets auf einmal „separat komplettieren“: Link #separat/A1,A3,… (Beutel- oder Setnummern) */
function sepBulkSets(id) {
  const want = String(id || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  const found = [], unknown = [];
  for (const w of want) {
    const s = Object.values(S.sets).find(x => (x.bag || '').toUpperCase() === w.toUpperCase()) || S.sets[setNum(w)];
    if (s) { if (!found.includes(s)) found.push(s); } else unknown.push(w);
  }
  return { found, unknown };
}
function vSepBulk(id) {
  const { found, unknown } = sepBulkSets(id), todo = found.filter(s => !s.separate);
  let h = '<h2>Separat komplettieren</h2><p class="mut" style="font-size:14px">Diese Sets sind fast fertig gebaut. Sie werden nicht mehr für Plätze vorgeschlagen. Fortschritt und Teile bleiben, wie sie sind.</p>';
  h += found.map(s => `<div class="sepline"><span class="bagno">${esc(s.bag || '–')}</span> ${esc(s.name)} <span class="mut">${esc(s.num.replace(/-1$/, ''))}</span>${s.separate ? ' <span class="chip">schon markiert</span>' : ''}${slotOf(s.num) ? ` <span class="chip">liegt auf ${slotOf(s.num)}</span>` : ''}</div>`).join('');
  if (unknown.length) h += `<p class="miss">Nicht gefunden: ${unknown.map(esc).join(', ')}</p>`;
  h += todo.length ? `<div class="row2" style="margin-top:14px"><button class="pri" data-a="sep-bulk" data-ids="${esc(id)}">${todo.length} Sets markieren</button></div>` : '<p class="empty">Alle schon markiert.</p>';
  return h + '<div class="row2"><a class="btn" href="#sets">Zur Set-Liste</a></div>';
}

/* Set-Liste sortieren und filtern (Auswahl bleibt gespeichert) */
const SORTS = [['bag', 'Beutel'], ['pct', 'Fertigstellung'], ['partsDesc', 'Meiste Teile'], ['partsAsc', 'Wenigste Teile'], ['theme', 'Thema'], ['name', 'Name']];
const PROGS = [['all', 'Alle'], ['open', 'Nicht begonnen'], ['work', 'In Arbeit'], ['almost', 'Fast fertig (ab 80 %)'], ['done', 'Fertig'], ['sep', 'Separat komplettieren']];
const NO_THEME = 'Ohne Thema';
const themeOf = s => s.theme || NO_THEME;
function progOk(f, st, pct) {
  if (f === 'open') return st === 'offen';
  if (f === 'work') return st === 'in Arbeit';
  if (f === 'almost') return st === 'in Arbeit' && pct >= 0.8;
  if (f === 'done') return st !== 'offen' && st !== 'in Arbeit';
  return true;
}
function setThemes() {
  const c = {};
  for (const s of Object.values(S.sets)) c[themeOf(s)] = (c[themeOf(s)] || 0) + 1;
  return Object.entries(c).sort((a, b) => (a[0] === NO_THEME) - (b[0] === NO_THEME) || b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
}
function vSets() {
  const cfg = S.settings, sort = cfg.setSort || 'bag', prog = cfg.setProg || 'all', theme = cfg.setTheme || '';
  const all = Object.values(S.sets);
  let list = all.map(s => { const t = tot(s), g = fnd(s); return { s, t, g, pct: t ? g / t : 0, st: status(s) }; });
  const open = addOpen || !list.length || busy;
  let h = backupBar();
  if (list.length) {
    const th = setThemes();
    h += `<div class="sticky"><input id="q" type="search" placeholder="Suchen: Teil, Set, Beutel, Thema" value="${esc(query)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Suchen"></div>`;
    if (th.length > 1 || theme) h += `<div class="chips sfch"><button class="${theme ? '' : 'pri'}" data-a="s-th" data-t="">Alle</button>${th.map(([n, c]) => `<button class="${theme === n ? 'pri' : ''}" data-a="s-th" data-t="${esc(n)}">${esc(n)} <span class="cnum">${c}</span></button>`).join('')}</div>`;
    h += `<div class="sfrow"><label>Sortieren <select id="ssort">${SORTS.map(([k, l]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>Fortschritt <select id="sprog">${PROGS.map(([k, l]) => `<option value="${k}" ${k === prog ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
  }
  if (!S.settings.key) h += `<div class="warnbox">Zum Anlegen von Sets fehlt der Rebrickable-Schlüssel – <a href="#settings">unter „Mehr“ eintragen</a>.</div>`;
  if (open) {
    h += `<div class="addbox"><div class="row2" style="margin:0"><input id="newset" inputmode="text" placeholder="Set-Nummer, z. B. 6086" autocomplete="off" aria-label="Set-Nummer" ${busy ? 'disabled' : ''}><button class="pri" data-a="add" ${busy ? 'disabled' : ''}>Laden</button></div>`;
    if (!busy) h += '<div class="row2" style="margin-bottom:0"><label class="btn" style="flex:1;margin:0;font-size:15px">CSV-Liste von Rebrickable importieren<input type="file" id="csvin" accept=".csv,text/csv,text/plain" hidden></label></div>';
    h += '</div>';
  }
  if (busy) h += `<p class="prog"><b>${esc(busy)}</b> <span id="prog"></span></p>`;
  const q = norm(query), hits = {};
  if (theme) list = list.filter(x => themeOf(x.s) === theme);
  if (prog === 'sep') list = list.filter(x => x.s.separate);
  else if (prog !== 'all') list = list.filter(x => progOk(prog, x.st, x.pct));
  if (q) list = list.filter(({ s }) => {
    if (norm(s.num + s.name).includes(q) || norm(s.bag) === q || norm((s.theme || '') + (s.subtheme || '')).includes(q)) return true;
    const its = s.items.filter(it => keysFor(it).includes(q) || norm(it.part).startsWith(q));
    if (its.length) { hits[s.num] = its; return true; }
    return false;
  });
  const byBag = (a, b) => bagNo(a.s.bag) - bagNo(b.s.bag);
  const cmp = {
    bag: byBag,
    pct: (a, b) => b.pct - a.pct || byBag(a, b),
    partsDesc: (a, b) => b.t - a.t || byBag(a, b),
    partsAsc: (a, b) => a.t - b.t || byBag(a, b),
    theme: (a, b) => (!a.s.theme - !b.s.theme) || String(a.s.theme || '').localeCompare(String(b.s.theme || ''), 'de') || byBag(a, b),
    name: (a, b) => a.s.name.localeCompare(b.s.name, 'de')
  }[sort] || byBag;
  list.sort((a, b) => (a.s.bagged - b.s.bagged) || cmp(a, b));
  const filtered = theme || prog !== 'all';
  if ((q || filtered) && !list.length) return h + `<p class="empty">Nichts gefunden.${filtered ? ' <button class="link" data-a="s-reset">Filter zurücksetzen</button>' : ''}</p>`;
  if (!list.length) return h + '<p class="empty">Noch keine Sets. Set-Nummer eingeben, solange du Internet hast – Teileliste und Bilder werden fürs Arbeiten offline gespeichert.</p>';
  if (filtered || sort !== 'bag') h += `<p class="mut sfinfo">${fmt(list.length)} von ${fmt(all.length)} Sets${filtered ? ' · <button class="link" data-a="s-reset">Filter zurücksetzen</button>' : ''}</p>`;
  let lastTheme = null;
  h += list.map(({ s, t, g, pct, st }) => {
    let head = '';
    if (sort === 'theme' && themeOf(s) !== lastTheme && !s.bagged) { lastTheme = themeOf(s); head = `<h3 class="sec">${esc(lastTheme)} (${list.filter(x => !x.s.bagged && themeOf(x.s) === lastTheme).length})</h3>`; }
    if (sort === 'theme' && s.bagged && lastTheme !== '#bagged') { lastTheme = '#bagged'; head = '<h3 class="sec">Eingebeutelt</h3>'; }
    const mc = missing(s).reduce((a, i) => a + i.qty - i.found, 0);
    const chip = (st === 'eingebeutelt' || st === 'komplett' ? `<span class="chip ok">${esc(st)}</span>` : '') + (s.separate && !s.bagged ? ' <span class="chip">separat</span>' : '');
    const pc = sort === 'pct' ? `<span class="pct">${Math.floor(pct * 100)} %</span> · ` : '';
    const tl = s.theme && sort !== 'theme' ? ` · ${esc(s.theme)}` : '';
    return head + `<a class="card" href="#set/${encodeURIComponent(s.num)}">${img(s.img)}<div><div class="l1"><span class="bagno">${esc(s.bag || '–')}</span><b>${esc(s.name)}</b></div><div class="bar"><i style="width:${t ? Math.round(g / t * 100) : 0}%"></i></div><div class="mut" style="font-size:13px">${esc(s.num.replace(/-1$/, ''))}${tl} · ${pc}${fmt(g)}/${fmt(t)} Teile${mc ? ` · <span class="miss">${fmt(mc)} fehlen</span>` : ''} ${chip}</div>${hits[s.num] ? hits[s.num].map(it => { const L = locate(it); return `<div class="nm">→ ${it.qty}× ${esc(it.part)} ${CN[it.color] || esc(it.color)} · ${L.boxes.length ? 'Kästchen ' + L.boxes.map(esc).join(', ') : 'kein Standort'}${L.printed ? ' · ' + PRT : ''}</div>`; }).join('') : ''}</div></a>`;
  }).join('');
  return h + `<div class="row2" style="margin-top:16px"><button data-a="toggleadd">${open ? 'Hinzufügen schließen' : '+ Sets hinzufügen'}</button><a class="btn" href="#print">Etiketten drucken</a></div>`;
}

/* ---------- Farbskala: alle Farben deiner Sets, nach Familie, hell → dunkel ---------- */
function hsl(hex) {
  const n = parseInt(String(hex || '888888').slice(0, 6), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
const FAMILIES = [['grau', 'Schwarz, Grau, Weiß'], ['braun', 'Braun, Beige'], ['rot', 'Rot'], ['orange', 'Orange'], ['gelb', 'Gelb'], ['gruen', 'Grün'], ['tuerkis', 'Türkis'], ['blau', 'Blau'], ['lila', 'Lila'], ['pink', 'Pink'], ['trans', 'Transparent'], ['spezial', 'Metallic, Perlmutt, Glitzer']];
function family(name, hex) {
  if (/^Trans/i.test(name)) return 'trans';
  if (/Chrome|Metallic|Pearl|Glitter|Speckle|Satin|Glow/i.test(name)) return 'spezial';
  const { h, s, l } = hsl(hex);
  if (s < 0.12 || l < 0.1 || l > 0.94) return 'grau';
  if (h >= 15 && h < 55 && (l < 0.42 || s < 0.5 || (s < 0.75 && l > 0.6))) return 'braun';
  if (h < 12 || h >= 340) return 'rot';
  if (h < 40) return 'orange'; if (h < 66) return 'gelb'; if (h < 170) return 'gruen'; if (h < 200) return 'tuerkis'; if (h < 255) return 'blau'; if (h < 290) return 'lila';
  return 'pink';
}
let famCache = { key: '', map: {} };
function families() {
  const key = Object.keys(S.sets).length + ':' + Object.values(S.sets).reduce((a, s) => a + s.items.length, 0);
  if (famCache.key === key) return famCache.map;
  const seen = {};
  for (const s of Object.values(S.sets)) for (const it of s.items) if (it.color && !seen[it.color]) seen[it.color] = it.rgb || '888888';
  const map = {};
  for (const [name, rgb] of Object.entries(seen)) (map[family(name, rgb)] ??= []).push({ name, rgb, l: hsl(rgb).l });
  for (const f in map) map[f].sort((x, y) => y.l - x.l);
  return (famCache = { key, map }).map;
}
function colorScale(it) {
  const fam = families()[family(it.color, it.rgb)] || [];
  if (fam.length < 2) return '';
  const k = fam.findIndex(c => c.name === it.color);
  return `<div class="cscale" title="hell → dunkel">${fam.map(c => `<i class="${c.name === it.color ? 'on' : ''}" style="background:#${esc(c.rgb)}"></i>`).join('')}<span>${k + 1}/${fam.length} hell→dunkel</span></div>`;
}

/* ---------- Gesuchte Farben: welche Farben eines Teils die offenen Sets noch brauchen ---------- */
function lab(hex) {
  const n = parseInt(String(hex || '888888').slice(0, 6), 16);
  const f = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const r = f(n >> 16 & 255), g = f(n >> 8 & 255), b = f(n & 255);
  const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  const x = t((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = t(r * 0.2126 + g * 0.7152 + b * 0.0722), z = t((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/* Zwei Farben, die man im Keller leicht verwechselt (Abstand im Lab-Farbraum klein) */
function similarColor(a, b) {
  if (a.color === b.color) return false;
  if (/^Trans/i.test(a.color) !== /^Trans/i.test(b.color)) return false;
  const p = lab(a.rgb), q = lab(b.rgb);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 30;
}
/* Zeilen {s, it, p} → je Farbe: Anzahl offen, wo (Platz oder Beutel), Bild in genau dieser Farbe */
function colorNeeds(rows) {
  const m = new Map();
  for (const { s, it, p } of rows) {
    if (it.kind === 'fig' || it.done || it.found >= it.qty) continue;
    const c = m.get(it.color) || { color: it.color, rgb: it.rgb, img: '', n: 0, where: [] };
    c.n += it.qty - it.found; if (!c.img && it.img) c.img = it.img;
    const w = p || s.bag || s.num; if (!c.where.includes(w)) c.where.push(w);
    m.set(it.color, c);
  }
  const out = [...m.values()].sort((a, b) => b.n - a.n || a.color.localeCompare(b.color));
  for (const c of out) { c.where.sort(boxSort); c.like = out.filter(o => similarColor(c, o)).map(o => o.color); }
  return out;
}
function colorCard(c, attrs, sel) {
  return `<button class="ccard${sel ? ' sel' : ''}" ${attrs}>${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : '<div class="ph">kein Bild</div>'}<i class="cbar" style="background:#${esc(c.rgb)}"></i>
    <span class="ct"><b>${CN[c.color] || esc(c.color)}</b>${CN[c.color] ? `<small class="mut">${esc(c.color)}</small>` : ''}
    <span class="cw"><b>${fmt(c.n)}×</b> ${c.where.map(esc).join(', ')}</span>${c.like.length ? `<span class="clike">ähnlich wie ${c.like.map(x => CN[x] || esc(x)).join(', ')} – genau vergleichen</span>` : ''}</span></button>`;
}
/* Alle offenen Stellen desselben Teils (auch Teilevarianten nicht – nur gleiche Nummer) in allen Sets */
function partRows(part) {
  const k = norm(part), rows = [];
  for (const s of Object.values(S.sets)) { if (s.bagged) continue; for (const it of s.items) if (it.kind !== 'fig' && norm(it.part) === k) rows.push({ s, it, p: slotOf(s.num) }); }
  return rows;
}

/* Eine Zeile beim Sammeln: großes Bild (antippen = groß), Anzahl, Farbe mit Skala, Knöpfe +1 / −1 / ✓ */
function itemRow(it, i, attrs, left, line2) {
  return `<div class="it2 ${it.done ? 'done' : ''}"><button class="pimg" data-a="zoom" ${attrs} data-i="${i}" aria-label="Teil groß anzeigen">${left}</button>
    <div class="pinfo"><div class="q">${it.found}<small> / ${it.qty}</small> <span class="cname"><span class="sw" style="background:#${esc(it.rgb)}"></span>${cn(it.color)}</span></div>${locate(it).printed ? `<div class="prtl">${PRT}</div>` : ''}${colorScale(it)}<div class="nm mut">${line2}</div></div>
    <div class="acts"><button class="plus" data-a="inc" ${attrs} data-i="${i}" ${it.done ? 'disabled' : ''} aria-label="ein Stück mehr">+1</button><button data-a="dec" ${attrs} data-i="${i}" aria-label="ein Stück weniger">−1</button><button class="fz" data-a="done" ${attrs} data-i="${i}" aria-label="${it.done ? 'Wieder öffnen' : 'Als fertig markieren'}">${it.done ? '↺' : '✓'}</button></div></div>`;
}
function vColors() {
  const map = families();
  let h = '<p class="mut" style="font-size:14px">Alle Farben deiner Sets, je Familie von hell nach dunkel. Bildschirm und Licht verfälschen Farben – verlass dich auf die Reihenfolge, nicht auf den genauen Ton.</p>';
  for (const [f, label] of FAMILIES) {
    const list = map[f]; if (!list || !list.length) continue;
    h += `<h3 class="sec">${esc(label)} (${list.length})</h3><div class="ctab">${list.map(c => `<div><i style="background:#${esc(c.rgb)}"></i><span><b>${CN[c.name] || esc(c.name)}</b>${CN[c.name] ? `<br><span class="mut">${esc(c.name)}</span>` : ''}</span></div>`).join('')}</div>`;
  }
  return h;
}
/* Im großen Bild: in welchen Farben deine offenen Sets dasselbe Teil noch brauchen */
function zoomColors(it) {
  if (it.kind === 'fig') return '';
  const cs = colorNeeds(partRows(it.part)), others = cs.filter(c => c.color !== it.color);
  if (!others.length) return `<p class="cone">✓ Dieses Teil brauchen deine offenen Sets nur in ${CN[it.color] || esc(it.color)}.</p>`;
  return `<h3 class="sec">Gesucht in ${cs.length} Farben</h3><div class="cgrid">${cs.sort((a, b) => (b.color === it.color) - (a.color === it.color)).map(c => colorCard(c, 'disabled', c.color === it.color)).join('')}</div>`;
}
function showZoom(s, it) {
  const L = locate(it), d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<div class="mbox zoom">${it.img ? `<img src="${esc(it.img)}" alt="">` : '<div class="ph" style="height:200px">kein Bild</div>'}
    <div class="q" style="margin-top:8px">${it.found}<small> / ${it.qty}</small> <span class="cname"><span class="sw big" style="background:#${esc(it.rgb)}"></span>${cnLong(it.color)}</span></div>${colorScale(it)}
    <div style="margin:6px 0"><b>${esc(it.part)}</b> · ${esc(it.name)}</div>
    <div class="mut" style="font-size:14px"><span class="bagno">${esc(s.bag || '–')}</span> ${esc(s.name)} · ${L.boxes.length ? 'Kästchen ' + L.boxes.map(esc).join(', ') : 'kein Kästchen'}${L.printed ? ' · ' + PRT : ''}</div>
    ${zoomColors(it)}
    <div class="row2"><button class="pri" data-m="0">Schließen</button></div></div>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-m]')) d.remove(); });
  document.body.appendChild(d);
}

function vSet(s) {
  const t = tot(s), g = fnd(s), st = status(s);
  const groups = new Map();
  s.items.forEach((it, i) => {
    const L = locate(it);
    const key = L.fig ? '~fig' : L.boxes.length ? L.boxes[0] : '~none';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ it, i, L });
  });
  const keys = [...groups.keys()].sort((a, b) => a.startsWith('~') - b.startsWith('~') || boxSort(a, b));
  const nDone = s.items.filter(i => i.done).length;
  const sp = slotOf(s.num);
  let h = `<div class="seth"><span class="bagbig">${esc(s.bag || '–')}</span><div><h2>${esc(s.name)}</h2><div class="mut" style="font-size:13px">${esc(s.num)}${s.year ? ' · ' + esc(s.year) : ''} · ${esc(st)}${sp ? ` · <a href="#slot/${sp}">auf ${sp}</a>` : ''}</div></div></div>
  ${s.separate && !s.bagged ? '<div class="sepnote">Wird separat komplettiert – nicht für Plätze vorgeschlagen.</div>' : ''}
  ${!sp && !s.bagged && !s.separate ? `<div class="row2" style="margin:6px 0 0"><button data-a="p-auto" data-s="${esc(s.num)}" style="min-height:36px">Auf freien Platz legen</button></div>` : ''}
  <div class="bar"><i style="width:${t ? Math.round(g / t * 100) : 0}%"></i></div>
  <div class="seg"><span class="mut">${fmt(g)} von ${fmt(t)} Teilen</span>${nDone ? `<button class="link" data-a="hide">${hideDone ? `${nDone} erledigte zeigen` : 'Erledigte ausblenden'}</button>` : ''}</div>`;
  let shown = 0;
  for (const k of keys) {
    const rows = groups.get(k).filter(x => !hideDone || !x.it.done)
      .sort((a, b) => a.it.color.localeCompare(b.it.color) || a.it.part.localeCompare(b.it.part));
    if (!rows.length) continue;
    shown += rows.length;
    const label = k === '~fig' ? 'Minifiguren' : k === '~none' ? 'Kein Kästchen erfasst' : (S.locs.labels[k] || '');
    h += `<div class="gh">${k.startsWith('~') ? `<span class="nr ${k === '~none' ? 'none' : ''}">${k === '~fig' ? '☺' : '?'}</span>` : `<a class="nr" href="#box/${esc(k)}" aria-label="Kästchen ${esc(k)} öffnen">${esc(k)}</a>`}<b>${esc(label)}</b></div>`;
    h += rows.map(({ it, i, L }) => {
      const extra = [];
      if (L.boxes.length > 1) extra.push('auch ' + L.boxes.slice(1).map(esc).join(', '));
      if (L.fuzzy) extra.push(L.via ? `Variante prüfen (${esc(L.via)})` : 'Variante prüfen');
      return itemRow(it, i, '', img(it.img), `${esc(it.part)} · ${esc(it.name)}${extra.length ? ' · ' + extra.join(' · ') : ''}`);
    }).join('');
  }
  if (!shown) h += `<p class="empty">${hideDone ? 'Alles erledigt.' : 'Keine Teile.'}</p>`;
  const mc = missing(s).reduce((a, i) => a + i.qty - i.found, 0);
  if (mc) h += `<p><a href="#shop">${fmt(mc)} fehlende Teile auf der Einkaufsliste</a></p>`;
  h += `<div class="row2" style="margin-top:18px">${s.bagged ? '<button data-a="unbag">Doch nicht eingebeutelt</button>' : `<button class="${nDone === s.items.length ? 'pri' : ''}" data-a="bag">Als eingebeutelt markieren</button>`}</div>
  <details><summary>Weitere Aktionen</summary>
  ${s.bagged ? '' : '<div class="row2"><button data-a="allhave">Ganzes Set als vorhanden markieren</button></div>'}
  ${s.bagged ? '' : `<div class="row2"><button data-a="separate">${s.separate ? 'Wieder für Plätze vorschlagen' : 'Separat komplettieren (nicht auf Plätze)'}</button></div>`}
  <div class="row2"><a class="btn" href="#print/${encodeURIComponent(s.num)}">Etikett drucken</a></div>
  <div class="row2"><input id="bagin" value="${esc(s.bag || '')}" autocapitalize="characters" autocomplete="off" aria-label="Beutelnummer" style="flex:0 1 100px"><button data-a="setbag">Beutelnummer ändern</button></div>
  <div class="row2"><button class="${armed === 'del' ? 'warn' : ''}" data-a="del">${armed === 'del' ? 'Wirklich löschen?' : 'Set löschen'}</button></div></details>`;
  return h;
}

function shopItems() {
  const out = [];
  for (const s of Object.values(S.sets)) for (const it of missing(s)) out.push({ s, it, n: it.qty - it.found });
  return out.sort((a, b) => a.s.num.localeCompare(b.s.num, 'de', { numeric: true }) || a.it.part.localeCompare(b.it.part));
}
function vShop() {
  const L = shopItems();
  if (!L.length) return '<p class="empty">Nichts zu kaufen. Teile landen hier, wenn du ✓ lange drückst und „… auf die Einkaufsliste“ wählst.</p>';
  const total = L.reduce((a, x) => a + x.n, 0);
  let h = `<p class="mut">${fmt(total)} Teile in ${fmt(L.length)} Positionen</p>
  <div class="row2"><button class="pri" data-a="share">Liste teilen</button><button data-a="cpxml">BrickLink-XML</button><button data-a="cpcsv">Rebrickable-CSV</button></div><div id="out"></div>`;
  let last = '';
  for (const x of L) {
    if (x.s.num !== last) { last = x.s.num; h += `<div class="gh"><span class="bagno" style="font-size:16px;padding:4px 8px">${esc(x.s.bag || '–')}</span><b>${esc(x.s.name)}</b></div>`; }
    const i = x.s.items.indexOf(x.it);
    h += `<div class="it">${img(x.it.img)}<div><div class="q">${x.n}× <span class="nm" style="font-size:14px;font-weight:500"><span class="sw" style="background:#${esc(x.it.rgb)}"></span>${cn(x.it.color)}</span></div><div class="nm mut">${esc(x.it.part)} · ${esc(x.it.name)}</div></div><div class="side"><button data-a="got" data-s="${esc(x.s.num)}" data-i="${i}">Erhalten</button></div></div>`;
  }
  return h;
}

function vSettings() {
  const l = S.locs, lb = S.meta.lastBackup, conf = S.settings.key && (S.settings.scriptUrl || S.settings.sheetId);
  const nShop = shopItems().reduce((a, x) => a + x.n, 0);
  return `${scriptWarn()}<div class="row2" style="margin:4px 0 0"><a class="btn" href="#shop">Einkaufsliste${nShop ? ` (${fmt(nShop)} Teile)` : ''}</a></div><h3 class="sec" style="margin-top:14px">Sicherung</h3>
  <p style="margin:4px 0">${lb ? `Zuletzt ${esc(tm(lb.at))} · ${fmt(lb.sets)} Sets` : 'Noch nie gesichert'}${S.meta.changes ? ` · <span class="miss">${fmt(S.meta.changes)} Änderungen offen</span>` : ''}</p>
  <label class="chk" style="margin:8px 0"><input type="checkbox" id="autob" ${S.settings.autoBackup !== false ? 'checked' : ''}> Automatisch sichern, sobald online</label>
  ${S.meta.lastAuto ? `<p class="${S.meta.lastAuto.ok ? 'mut' : 'miss'}" style="font-size:13px;margin:0">Letzte automatische Sicherung ${esc(tm(S.meta.lastAuto.at))}: ${S.meta.lastAuto.ok ? 'ok' : esc(S.meta.lastAuto.err || 'Fehler')}</p>` : ''}
  <div class="row2"><button class="pri" data-a="b-save">Jetzt sichern</button><button data-a="b-list">Wiederherstellen …</button></div><div id="bout"></div>
  <h3 class="sec">Kästchenliste</h3>
  <p style="margin:4px 0">${l.updated ? `Stand ${esc(tm(l.updated))} · ${fmt(Object.values(l.boxes || {}).filter(b => b.parts).length)} Kästchen belegt` : 'Noch nicht geladen'}</p>
  ${moveBar()}<div class="row2"><button data-a="locs">Jetzt laden</button></div>
  ${vPlanSettings()}
  <h3 class="sec">Werkzeuge</h3>
  <div class="row2"><a class="btn" href="#review">Kästchen prüfen</a><a class="btn" href="#ruler">Lineal für Längen</a><a class="btn" href="#colors">Farbtafel</a></div>
  <h3 class="sec">Offline</h3>
  <div class="row2"><button data-a="imgs">Bilder aller Sets laden</button></div><p class="mut" id="imgprog" style="margin:0">Einmal mit WLAN, damit im Keller alle Teilebilder da sind.</p>
  <details ${conf ? '' : 'open'}><summary>Verbindungen</summary>
  <label for="k">Rebrickable-API-Schlüssel</label><input id="k" value="${esc(S.settings.key)}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <p class="mut" style="margin:4px 0">rebrickable.com → Profil → Settings → API → „Generate new API key“</p>
  <label for="sh">Google-Tabelle (ID)</label><input id="sh" value="${esc(S.settings.sheetId)}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <label for="su">Skript-URL</label><input id="su" value="${esc(S.settings.scriptUrl)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec">
  <label for="tk">Skript-Schlüssel</label><input id="tk" value="${esc(S.settings.token)}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div class="row2"><button class="pri" data-a="savecfg">Speichern</button><button data-a="ping">Verbindung testen</button></div><div id="pingout"></div></details>
  <details><summary>Sicherung als Text</summary>
  <div class="row2"><button data-a="export">Teilen/Kopieren</button><button data-a="importshow">Einspielen</button></div><div id="out"></div></details>
  <p class="mut" style="margin-top:20px;font-size:13px">App ${VERSION}${S.meta.script ? ` · Skript v${esc(S.meta.script.version)}` : ''} · <span id="persist"></span></p>`;
}

function labelsFor(r) {
  if (r.id) return [S.sets[r.id]].filter(Boolean);
  let list = Object.values(S.sets).sort((a, b) => a.num.localeCompare(b.num, 'de', { numeric: true }));
  return printNew ? list.filter(s => !s.printed) : list;
}
function vPrint(id) {
  const r = route(), sets = labelsFor(r), size = S.settings.label || 'a6', per = size === 'a5' ? 2 : 4;
  let h = `<div class="noprint">
  <div class="row2"><select id="lsize" aria-label="Format"><option value="a5" ${size === 'a5' ? 'selected' : ''}>A5 – 2 pro A4-Blatt</option><option value="a6" ${size === 'a6' ? 'selected' : ''}>A6 – 4 pro A4-Blatt</option></select></div>`;
  if (!r.id) h += `<div class="row2"><button data-a="pnew">${printNew ? 'Zeigt: nur noch nicht gedruckte' : 'Zeigt: alle Sets'} (umschalten)</button></div>`;
  h += `<div class="row2"><button class="pri" data-a="print" ${sets.length ? '' : 'disabled'}>${sets.length} ${sets.length === 1 ? 'Etikett' : 'Etiketten'} drucken</button></div>
  <p class="mut">A4, Skalierung 100 %, an den Linien schneiden.</p>`;
  const done = Object.values(S.sets).filter(s => s.printed).sort((x, y) => String(y.added).localeCompare(String(x.added)));
  if (!r.id && done.length) {
    const last = (S.meta.lastPrint || []).filter(n => S.sets[n] && S.sets[n].printed);
    h += `<details><summary>Schon gedruckt (${done.length}) – zurücksetzen</summary>
    ${last.length ? `<div class="row2"><button data-a="unprintlast">Letzten Druck zurücknehmen (${last.length})</button></div>` : ''}
    <p class="mut" style="font-size:14px">Neueste Sets zuerst. Antippen, um ein Set wieder zu den ungedruckten zu legen.</p>
    ${done.map(s => `<div class="row2" style="align-items:center"><span style="flex:1"><b>${esc(s.bag || '–')}</b> ${esc(s.num.replace(/-1$/, ''))} · ${esc(s.name)}</span><button data-a="unprint" data-s="${esc(s.num)}" style="flex:none">Nochmal</button></div>`).join('')}</details>`;
  }
  h += `</div>`;
  if (!sets.length) return h + '<p class="empty">Alle Sets haben schon ein Etikett. Oben auf „alle Sets“ umschalten, um sie erneut zu drucken.</p>';
  for (let i = 0; i < sets.length; i += per) {
    h += `<div class="sheet ${size}">` + sets.slice(i, i + per).map(s => {
      const mc = missing(s).reduce((a, x) => a + x.qty - x.found, 0);
      return `<div class="lbl">${s.img ? `<img src="${esc(s.img)}" alt="">` : '<div class="ph">kein Bild</div>'}
      <div class="lnum">${esc(s.bag || '')}</div><div class="lname">${esc(s.num.replace(/-1$/, ''))} · ${esc(s.name)}</div>
      <div class="lmeta">${s.year ? esc(s.year) + ' · ' : ''}${fmt(tot(s))} Teile${mc ? ` · fehlen: ${fmt(mc)}` : ''}</div>
      <div class="lbag">Beutel ____ von ____</div></div>`;
    }).join('') + '</div>';
  }
  return h;
}

/* ---------- Exporte ---------- */
function shopText() {
  return 'Lego-Einkaufsliste\n' + shopItems().map(x => `${x.n}x ${x.it.part} ${x.it.color}${CN[x.it.color] ? ' ('+CN[x.it.color]+')' : ''} – ${x.it.name} (Set ${x.s.num})`).join('\n');
}
function shopCSV() {
  const m = new Map();
  for (const x of shopItems()) { if (x.it.kind !== 'part') continue; const k = x.it.part + ',' + x.it.colorId; m.set(k, (m.get(k) || 0) + x.n); }
  return 'Part,Color,Quantity\n' + [...m].map(([k, n]) => k + ',' + n).join('\n');
}
async function ensureBLColors() {
  if (S.blColors) return;
  const cs = await apiAll('/colors/?page_size=1000');
  S.blColors = {};
  for (const c of cs) { const e = c.external_ids && c.external_ids.BrickLink; if (e && e.ext_ids && e.ext_ids.length) S.blColors[c.id] = e.ext_ids[0]; }
  save('blColors');
}
async function shopXML() {
  const need = shopItems().some(x => x.it.kind === 'part' && x.it.blColor == null);
  if (need) { try { await ensureBLColors(); } catch (e) { toast('Für BrickLink-Farben kurz online sein'); } }
  const m = new Map(), skipped = [];
  for (const x of shopItems()) {
    if (x.it.kind !== 'part') { skipped.push(x.it.part); continue; }
    const id = (x.it.bl && x.it.bl[0]) || x.it.part, col = x.it.blColor ?? (S.blColors && S.blColors[x.it.colorId]);
    if (col == null) { skipped.push(x.it.part); continue; }
    const k = id + '|' + col; m.set(k, (m.get(k) || 0) + x.n);
  }
  const xml = '<INVENTORY>\n' + [...m].map(([k, n]) => { const [id, c] = k.split('|'); return `<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>${esc(id)}</ITEMID><COLOR>${esc(c)}</COLOR><MINQTY>${n}</MINQTY></ITEM>`; }).join('\n') + '\n</INVENTORY>';
  if (skipped.length) toast(`${skipped.length} Positionen (z. B. Minifiguren) nicht im XML, siehe Textliste`);
  return xml;
}
async function copyOut(txt) {
  try { await navigator.clipboard.writeText(txt); toast('Kopiert'); }
  catch (e) { const o = $('#out'); if (o) { o.innerHTML = '<textarea readonly></textarea>'; const t = o.querySelector('textarea'); t.value = txt; t.select(); } toast('Bitte manuell kopieren'); }
}
async function shareOut(txt, title) {
  if (navigator.share) { try { await navigator.share({ title, text: txt }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyOut(txt);
}

/* ---------- Klicks ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, r = route();
  if (a !== 'del') armed = null;
  if (a === 'toggleadd') { addOpen = !addOpen; render(); if (addOpen) { const i = $('#newset'); if (i) i.focus(); } return; }
  if (a === 'pnew') { printNew = !printNew; render(); return; }
  if (a === 'unprint') { const s = S.sets[el.dataset.s]; if (s) { s.printed = false; save('sets'); render(); toast(`${s.num.replace(/-1$/, '')} wieder bei den ungedruckten`); } return; }
  if (a === 'unprintlast') { for (const n of S.meta.lastPrint || []) if (S.sets[n]) S.sets[n].printed = false; toast(`${(S.meta.lastPrint || []).length} wieder bei den ungedruckten`); S.meta.lastPrint = []; save('sets'); save('meta'); render(); return; }
  if (a === 'print') {
    // window.print() muss direkt im Tipp passieren, sonst blockt iOS die Druckvorschau.
    // Gedruckte lassen sich unten unter „Schon gedruckt“ zurücksetzen.
    const sets = labelsFor(r);
    for (const s of sets) s.printed = true;
    S.meta.lastPrint = sets.map(s => s.num); save('sets'); save('meta');
    try { window.print(); } catch (e) { toast('Drucken wird hier nicht unterstützt'); }
    return;
  }
  if (a === 'add') { const v = $('#newset').value.trim(); if (v) addSet(v); return; }
  if (a === 'hide') { hideDone = !hideDone; render(); return; }
  if (a === 'boxgo') { const v = ($('#boxgo').value || '').trim(); if (/^\d+$/.test(v)) location.hash = '#box/' + (+v); else toast('Bitte eine Kästchennummer eingeben'); return; }
  if (a === 'setbag' && r.v === 'set') {
    const s = S.sets[r.id], v = ($('#bagin').value || '').trim().toUpperCase();
    if (!bagNo(v)) { toast('Format: A und Zahl, z. B. A12'); return; }
    if (v === s.bag) return;
    const other = Object.values(S.sets).find(x => x !== s && x.bag === v);
    if (other) { toast(`${v} hat schon ${other.num} ${other.name}`); return; }
    if (!await ask(`<h3>Beutelnummer ändern?</h3><p>${esc(s.num)} ${esc(s.name)}<br>${esc(s.bag || '–')} → <b>${esc(v)}</b></p><p class="mut">Ist das Etikett schon gedruckt, danach neu drucken.</p>`, 'Ändern')) return;
    s.bag = v; s.printed = false; save('sets'); render(); return;
  }
  if (a === 's-th') { S.settings.setTheme = S.settings.setTheme === el.dataset.t ? '' : el.dataset.t; save('settings'); render(); return; }
  if (a === 'sep-bulk') { const { found } = sepBulkSets(el.dataset.ids); found.forEach(s => { s.separate = true; }); save('sets'); toast(`${found.length} Sets werden separat komplettiert`); S.settings.setProg = 'sep'; save('settings'); location.hash = '#sets'; return; }
  if (a === 's-reset') { S.settings.setTheme = ''; S.settings.setProg = 'all'; save('settings'); render(); return; }
  if (a === 'undo') return histStep(hist.undo, hist.redo, false);
  if (a === 'redo') return histStep(hist.redo, hist.undo, true);
  if (r.v === 'set' || (r.v === 'box' && el.dataset.s)) {
    const s = r.v === 'set' ? S.sets[r.id] : S.sets[el.dataset.s]; if (!s) return;
    if (r.v === 'box' && !['inc', 'dec', 'done', 'zoom'].includes(a)) return;
    if (a === 'bag' || a === 'unbag') { s.bagged = a === 'bag'; save('sets'); const sp = s.bagged && slotOf(s.num); if (sp) { delete S.slots[sp]; save('slots'); toast(`${sp} ist wieder frei`); } render(); return; }
    if (a === 'allhave') {
      const open = s.items.map((t, i) => ({ t, i })).filter(x => x.t.found < x.t.qty || !x.t.done);
      if (!open.length) { toast('Alle Teile sind schon vorhanden'); return; }
      const n = open.reduce((a, x) => a + Math.max(0, x.t.qty - x.t.found), 0);
      if (!await ask(`<h3>Ganzes Set als vorhanden markieren?</h3><p>${esc(s.bag || s.num)} ${esc(s.name)}</p><p>Alle Zeilen gelten dann als komplett gefunden${n ? ` (<b>${fmt(n)}</b> Teile mehr als bisher gezählt)` : ''}. Nichts kommt auf die Einkaufsliste.</p><p class="mut" style="font-size:14px">Rückgängig geht mit dem Pfeil unten.</p>`, 'Alle vorhanden')) return;
      const all = open.map(x => { const before = { found: x.t.found, done: x.t.done }; x.t.found = x.t.qty; x.t.done = true; return { i: x.i, before, after: { found: x.t.found, done: true } }; });
      hist.undo.push({ s: s.num, i: -1, all, label: `${s.bag || s.num} · ganzes Set vorhanden` });
      if (hist.undo.length > 200) hist.undo.shift();
      hist.redo = []; save('sets'); render(); toast('Ganzes Set als vorhanden markiert'); return;
    }
    if (a === 'separate') { s.separate = !s.separate; save('sets'); render(); toast(s.separate ? `${s.bag || s.num} wird separat komplettiert` : `${s.bag || s.num} wieder für Plätze`); return; }
    if (a === 'del') { if (armed !== 'del') { armed = 'del'; render(); return; } delete S.sets[s.num]; armed = null; save('sets'); location.hash = '#sets'; toast('Set gelöscht'); return; }
    const it = s.items[+el.dataset.i]; if (!it) return;
    const before = { found: it.found, done: it.done };
    if (a === 'inc') { if (it.done) return; it.found = Math.min(it.qty, it.found + 1); if (it.found >= it.qty) it.done = true; }
    if (a === 'dec') { it.found = Math.max(0, it.found - 1); it.done = false; }
    if (a === 'zoom') { showZoom(s, it); return; }
    if (a === 'done') {
      const long = el.dataset.long === '1'; delete el.dataset.long;
      if (!long && el._skip && Date.now() < el._skip) { el._skip = 0; return; } // Klick nach langem Drücken
      const p = slotOf(s.num), where = esc(p ? `${p} · ${s.bag || ''}` : s.bag || s.num);
      if (long) {
        const c = await askDone(it, where); if (!c) return;
        if (c.m === 'all') { it.found = it.qty; it.done = true; }
        else if (c.m === 'shop') { it.found = c.n; it.done = true; toast(`${it.qty - it.found}× auf die Einkaufsliste`); }
        else { it.found = c.n; it.done = false; toast(`${it.found} von ${it.qty} – Rest bleibt offen`); }
      } else if (it.done) it.done = false;
      else { it.found = it.qty; it.done = true; toast(`✓ ${it.qty}× ${CN[it.color] || it.color}${p ? ' → ' + p : ''} · weniger? ✓ lange drücken`); }
    }
    if (before.found !== it.found || before.done !== it.done) {
      hist.undo.push({ s: s.num, i: +el.dataset.i, before, after: { found: it.found, done: it.done }, label: `${s.bag || s.num} · ${it.part} ${CN[it.color] || it.color}` });
      if (hist.undo.length > 200) hist.undo.shift();
      hist.redo = [];
    }
    save('sets'); render(); return;
  }
  if (a === 'got') { const s = S.sets[el.dataset.s], it = s && s.items[+el.dataset.i]; if (it) { it.found = it.qty; it.done = true; save('sets'); render(); toast('Als erhalten eingetragen'); } return; }
  if (a === 'share') return shareOut(shopText(), 'Lego-Einkaufsliste');
  if (a === 'cpcsv') return copyOut(shopCSV());
  if (a === 'cpxml') return copyOut(await shopXML());
  if (a === 'savecfg' || a === 'locs' || a === 'ping') {
    S.settings.key = $('#k').value.trim(); S.settings.sheetId = $('#sh').value.trim();
    S.settings.scriptUrl = $('#su').value.trim(); S.settings.token = $('#tk').value.trim(); save('settings');
    if (a === 'ping') {
      const o = $('#pingout'); o.innerHTML = '<p class="mut">Teste …</p>';
      try { const j = await gs({ action: 'ping' }); S.meta.script = { version: j.version || 0, at: new Date().toISOString() }; save('meta'); o.innerHTML = `<div class="okbox">Verbunden mit „${esc(j.spreadsheet)}“ · ${fmt(j.filled)} Kästchen belegt · Skript v${esc(j.version)}</div>`; }
      catch (e) { o.innerHTML = `<div class="errbox"><b>${esc(e.step || 'Fehler')}</b>: ${esc(e.message)}</div>`; }
      return;
    }
    if (a === 'savecfg') { toast('Gespeichert'); return; }
    el.disabled = true; el.textContent = 'Lade …';
    try { const n = await loadLocs(); toast(fmt(n) + ' Teilenummern geladen'); } catch (e) { toast(e.message); }
    render(); return;
  }
  if (a === 'imgs') {
    if (!navigator.onLine) { toast('Geht nur mit Internet'); return; }
    const list = Object.values(S.sets), urls = [...new Set(list.flatMap(s => [s.img, ...s.items.map(i => i.img)]).filter(Boolean))];
    el.disabled = true; let n = 0, fail = 0; const p = $('#imgprog');
    const work = async () => { while (urls.length) { const u = urls.shift(); try { await fetch(u, { mode: 'no-cors' }); } catch (e) { fail++; } n++; if (p && n % 20 === 0) p.textContent = `${fmt(n)} Bilder geladen …`; } };
    const total = urls.length;
    await Promise.all([work(), work(), work(), work(), work(), work()]);
    if (p) p.textContent = `Fertig: ${fmt(total - fail)} von ${fmt(total)} Bildern offline verfügbar${fail ? ` – ${fmt(fail)} fehlgeschlagen, bitte nochmal tippen` : ''}.`;
    el.disabled = false; return;
  }
  if (a === 'export') return shareOut(JSON.stringify({ app: 'lego-lager', v: 1, at: new Date().toISOString(), settings: { sheetId: S.settings.sheetId }, sets: S.sets, scan: S.scan }), 'Lego-Lager Sicherung');
  if (a === 'importshow') { $('#out').innerHTML = '<textarea id="imp" placeholder="Sicherung hier einfügen"></textarea><div class="row2"><button class="pri" data-a="import">Einspielen</button></div>'; return; }
  if (a === 'import') {
    try { const j = JSON.parse($('#imp').value); if (j.app !== 'lego-lager' || !j.sets) throw 0; S.sets = j.sets; assignBags(); save('sets'); toast('Sicherung eingespielt – jetzt noch „Bilder offline laden“'); render(); }
    catch (e) { toast('Das ist keine gültige Sicherung'); }
    return;
  }
});
document.addEventListener('input', ev => {
  if (ev.target.id !== 'q') return;
  query = ev.target.value;
  const pos = ev.target.selectionStart; render();
  const i = $('#q'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
});
document.addEventListener('change', async ev => {
  if (ev.target.id === 'ssort' || ev.target.id === 'sprog') { S.settings[ev.target.id === 'ssort' ? 'setSort' : 'setProg'] = ev.target.value; save('settings'); render(); return; }
  if (ev.target.id === 'lsize') { S.settings.label = ev.target.value; save('settings'); render(); return; }
  if (ev.target.id !== 'csvin' || !ev.target.files[0] || busy) return;
  const txt = await ev.target.files[0].text();
  importSets(txt);
});
document.addEventListener('change', ev => { if (ev.target.id === 'autob') { S.settings.autoBackup = ev.target.checked; save('settings'); toast(ev.target.checked ? 'Automatische Sicherung an' : 'Automatische Sicherung aus'); } });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'boxgo') { ev.preventDefault(); const b = $('[data-a="boxgo"]'); if (b) b.click(); return; } if (ev.key === 'Enter' && ev.target.id === 'newset') { ev.preventDefault(); const v = ev.target.value.trim(); if (v && !busy) addSet(v); } });
addEventListener('hashchange', () => { armed = null; render(); scrollTo(0, 0); });

/* ---------- Online-Status, Start ---------- */
const net = () => { $('#net').hidden = navigator.onLine; };
addEventListener('online', net); addEventListener('offline', net);

(async () => {
  net();
  try {
    for (const k of ['settings', 'locs', 'sets', 'blColors', 'scan', 'meta', 'slots', 'review', 'moves', 'wave', 'themes']) { const v = await idb.get(k); if (v) S[k] = k === 'settings' ? { ...S.settings, ...v } : v; }
  } catch (e) { toast('Gerätespeicher nicht verfügbar'); }
  const bad = Object.values(S.sets || {}).filter(s => !s || !Array.isArray(s.items) || s.items.some(i => !i || typeof i.qty !== 'number' || typeof i.found !== 'number'));
  if (bad.length) { S.damaged = bad.length; } else { const n = assignBags(); if (n) toast(n + ' Sets haben Beutelnummern bekommen'); }
  try { useVariants(await idb.get('variants')); } catch (e) {}
  applySlotCount();
  render();
  loadVariants().then(() => { const ae = document.activeElement; if (!(ae && /INPUT|TEXTAREA/.test(ae.tagName))) render(); });
  setTimeout(loadThemes, 4000);
  addEventListener('online', () => setTimeout(loadThemes, 2000));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) {
    try { const p = await navigator.storage.persist(); const e = $('#persist'); if (e) e.textContent = p ? 'Speicher dauerhaft' : 'Speicher nicht garantiert'; } catch (e) {}
  }
  if (navigator.onLine && (S.settings.sheetId || S.settings.scriptUrl) && (!S.locs.updated || Date.now() - Date.parse(S.locs.updated) > 6 * 3600e3)) {
    loadLocs().then(() => render()).catch(() => {});
  }
})();

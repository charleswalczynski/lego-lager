'use strict';
/* =========================================================
   Prüfen: je Kästchen dein Foto neben dem Referenzbild der eingetragenen Teilenummer.
   Einmal online vorbereiten (Fotos aus Drive, Bilder von Rebrickable), danach offline.
   Ergebnis je Kästchen: ok / falsch / unsicher (+ Notiz). „Übernehmen“ schreibt die
   Notiz „Prüfung: …“ in die Tabelle – Teilenummern werden dabei nicht verändert.
   ========================================================= */
let rvFilter = 'suspect', rvBusy = '', rvShown = 40;
const RV = () => (S.review ||= { res: {}, photos: {}, refs: {}, prepared: null });
const rvURL = {};

/* Kästchen gruppieren, die laut Nummer (inkl. Varianten) dasselbe Teil enthalten könnten */
function rvClusters() {
  const B = S.locs.boxes || {}, boxes = Object.keys(B).filter(b => B[b] && B[b].parts);
  const par = {}; const f = x => { par[x] ??= x; while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const byKey = {};
  for (const b of boxes) for (const p of splitParts(B[b].parts)) for (const k of keysFor({ part: p })) for (const kk of [k, ...variantsOf(k)]) (byKey[kk] ??= new Set()).add(b);
  for (const set of Object.values(byKey)) { const a = [...set]; for (let i = 1; i < a.length; i++) { const x = f(a[0]), y = f(a[i]); if (x !== y) par[y] = x; } }
  const g = {}; for (const b of boxes) (g[f(b)] ??= []).push(b);
  return Object.values(g).map(x => x.sort(boxSort)).sort((a, b) => boxSort(a[0], b[0]));
}

/* ---------- Selten: Teilenummer kommt in (fast) keinem deiner Sets vor → vermutlich falsche Variante ---------- */
const SU_MIN_SETS = 10;
let SUI = null, SUkey = '';
function setIndex() {
  const key = Object.keys(S.sets).sort().join();
  if (SUI && SUkey === key) return SUI;
  SUI = new Map(); SUkey = key;
  for (const s of Object.values(S.sets)) for (const it of s.items || []) {
    if (it.kind && it.kind !== 'part') continue;
    for (const k of keysFor(it)) { const m = SUI.get(k) || SUI.set(k, new Map()).get(k); m.set(s.num, (m.get(s.num) || 0) + (it.qty || 0)); }
  }
  return SUI;
}
/* Für eine Teilenummer (oder mehrere mit Komma): in wie vielen Sets, und ob eine Variante häufiger vorkommt */
function setUse(parts) {
  const nSets = Object.keys(S.sets).length;
  if (nSets < SU_MIN_SETS) return null;
  const ps = splitParts(parts); if (!ps.length) return null;
  const I = setIndex(), ks = new Set(), own = new Set();
  for (const p of ps) for (const k of keysFor({ part: p })) ks.add(k);
  for (const k of ks) for (const s of (I.get(k) || new Map()).keys()) own.add(s);
  const bases = new Set([...ks].map(k => k.replace(/[a-z]+$/, '')));
  const cand = new Set();
  for (const k of ks) for (const v of variantsOf(k)) if (!ks.has(v)) cand.add(v);
  for (const k of I.keys()) if (!ks.has(k) && !PRINT_RE.test(k) && bases.has(k.replace(/[a-z]+$/, ''))) cand.add(k);
  const sug = [];
  for (const v of cand) { const m = I.get(v); if (!m) continue; const extra = [...m.keys()].filter(s => !own.has(s)).length; if (extra) sug.push({ part: v, sets: m.size, extra }); }
  sug.sort((a, b) => b.extra - a.extra || a.part.localeCompare(b.part));
  const best = sug[0], n = own.size;
  const rare = n === 0 || (n <= 2 && best && best.sets >= 3 * n);
  return { n, nSets, sug: sug.slice(0, 2), rare };
}
const setsTxt = n => n === 1 ? '1 Set' : `${n} Sets`;
function rareText(p, u) {
  return `${p}: ${u.n ? `nur in ${setsTxt(u.n)}` : 'in keinem'} deiner ${u.nSets} Sets – bitte prüfen, ob die Variante stimmt.${u.sug.length ? ` Häufiger: ${u.sug.map(x => `${x.part} (${setsTxt(x.sets)})`).join(', ')}.` : ' (Oder aus einem noch nicht erfassten Set.)'}`;
}
/* Warnungen je Teilenummer, für Erfassen-Prüfung */
function rareWarnings(parts) {
  const w = [], all = setUse(parts);
  if (!all || !all.rare) return w; /* zusammen kommen die Nummern in Sets vor (z. B. „2436, 28802“) */
  for (const p of splitParts(parts)) { const u = setUse(p); if (u && u.rare) w.push(rareText(p, u)); }
  return w;
}
/* Knöpfe „stattdessen 28802“ beim Erfassen */
function rareSugHTML(parts) {
  let h = ''; const all = setUse(parts);
  if (!all || !all.rare) return h;
  for (const p of splitParts(parts)) {
    const u = setUse(p); if (!u || !u.rare) continue;
    for (const x of u.sug) h += `<button data-a="s-sug" data-p="${esc(p)}" data-v="${esc(x.part)}">${esc(x.part)} statt ${esc(p)}</button><button data-a="s-sugadd" data-p="${esc(p)}" data-v="${esc(x.part)}">beide</button>`;
  }
  return h ? `<div class="row2 sugrow">${h}</div>` : '';
}
function rareBoxes() {
  const B = S.locs.boxes || {}, out = [];
  if (Object.keys(S.sets).length < SU_MIN_SETS) return out;
  for (const b of Object.keys(B)) {
    if (!B[b] || !B[b].parts) continue;
    const u = setUse(B[b].parts);
    if (u && u.rare) out.push(b);
  }
  return out.sort(boxSort);
}
function rareLine(b) {
  const x = (S.locs.boxes || {})[b]; if (!x) return '';
  const u = setUse(x.parts); if (!u || !u.rare) return '';
  return `<div class="warnbox" style="margin:6px 0 0;font-size:14px">⚠︎ ${esc(rareText(x.parts, u))}</div>`;
}

function rvMain(b) { const ph = RV().photos[b] || []; return ph[(RV().pick || {})[b] || 0] || ph[0]; }
async function rvPhotoURL(id) {
  if (rvURL[id]) return rvURL[id];
  const v = await idb.get('rv:' + id);
  return v ? (rvURL[id] = URL.createObjectURL(new Blob([v.buf], { type: v.type || 'image/jpeg' }))) : '';
}
function rvFill() {
  document.querySelectorAll('img[data-rvp]').forEach(async el => {
    const u = await rvPhotoURL(el.dataset.rvp);
    if (u) el.src = u; else el.replaceWith(Object.assign(document.createElement('div'), { className: 'ph rvph', textContent: 'Foto nicht geladen' }));
  });
}

function rvCard(b, inGroup) {
  const R = RV(), B = S.locs.boxes || {}, x = B[b] || {}, res = R.res[b], ph = R.photos[b] || [], m = rvMain(b);
  const st = res ? { ok: '<span class="chip ok">stimmt</span>', bad: '<span class="chip bad">falsch</span>', uns: '<span class="chip warnchip">unsicher</span>' }[res.v] : '';
  const parts = splitParts(x.parts);
  return `<div class="rv${inGroup ? ' ing' : ''}" id="rv-${esc(b)}">
    <div class="rvh"><a class="nr" href="#box/${esc(b)}">${esc(b)}</a><div style="min-width:0"><b>${esc(x.parts)}</b> ${st}<div class="nm mut">${esc(x.name || '')}${x.note ? ' · ' + esc(x.note) : ''}</div></div></div>
    ${rvFilter === 'rare' ? rareLine(b) : ''}
    <div class="rvimgs"><figure>${m ? `<img data-rvp="${esc(m.id)}" alt="Foto Kästchen ${esc(b)}" ${ph.length > 1 ? `data-a="v-next" data-b="${esc(b)}"` : ''}>` : '<div class="ph rvph">kein Foto</div>'}<figcaption>Dein Foto${ph.length > 1 ? ` (${((R.pick || {})[b] || 0) + 1}/${ph.length}, tippen)` : ''}</figcaption></figure>
    ${parts.slice(0, 2).map(p => `<figure>${R.refs[norm(p)] ? `<img src="${esc(R.refs[norm(p)])}" alt="Referenz ${esc(p)}" loading="lazy">` : '<div class="ph rvph">kein Referenzbild</div>'}<figcaption>${esc(p)}</figcaption></figure>`).join('')}</div>
    <div class="rvbtn"><button class="${res && res.v === 'ok' ? 'pri' : ''}" data-a="v-ok" data-b="${esc(b)}">✓ Stimmt</button><button class="${res && res.v === 'bad' ? 'warn' : ''}" data-a="v-bad" data-b="${esc(b)}">✗ Falsch</button><button class="${res && res.v === 'uns' ? 'pri' : ''}" data-a="v-uns" data-b="${esc(b)}" aria-label="unsicher">?</button></div>
    ${res && res.v !== 'ok' ? `<input class="rvnote" data-b="${esc(b)}" value="${esc(res.note || '')}" placeholder="Was stimmt nicht? z. B. „hat Noppen unten“" aria-label="Notiz zu Kästchen ${esc(b)}">` : ''}
    ${res && res.synced ? `<div class="mut" style="font-size:12px;margin-top:4px">in Tabelle vermerkt ${esc(tm(res.synced))}</div>` : ''}</div>`;
}

function vReview() {
  const R = RV(), clusters = rvClusters(), all = clusters.flat();
  const sus = clusters.filter(g => g.length > 1);
  const rare = rareBoxes();
  const n = { ok: 0, bad: 0, uns: 0 }; for (const b of all) if (R.res[b]) n[R.res[b].v]++;
  const done = n.ok + n.bad + n.uns, pend = all.filter(b => R.res[b] && R.res[b].v !== 'ok' && !R.res[b].synced).length;
  let h = '';
  if (!S.locs.updated) return '<p class="empty">Erst unter „Mehr“ die Kästchenliste laden.</p>';
  h += `<div class="bar"><i style="width:${all.length ? Math.round(done / all.length * 100) : 0}%"></i></div>
    <div class="seg"><span class="mut">${fmt(done)} von ${fmt(all.length)} geprüft · <b>${n.bad}</b> falsch · <b>${n.uns}</b> unsicher</span></div>`;
  if (rvBusy) h += `<div class="addbox"><b>${esc(rvBusy)}</b> <span id="rvprog"></span></div>`;
  else if (!R.prepared) h += `<div class="addbox"><b>Einmal vorbereiten</b><p class="mut" style="font-size:14px;margin:4px 0 8px">Lädt deine Fotos aus Drive und die Referenzbilder, damit das Prüfen danach offline geht (auch im Keller). Dauert ein paar Minuten, am besten im WLAN.</p><button class="pri wide" data-a="v-prep">Jetzt vorbereiten</button></div>`;
  else h += `<p class="mut" style="font-size:13px;margin:6px 0">Vorbereitet ${esc(tm(R.prepared.at))} · ${fmt(R.prepared.photos)} Fotos · ${fmt(R.prepared.refs)} Referenzbilder · <button class="link" data-a="v-prep">aktualisieren</button></p>`;
  if (pend) h += `<div class="warnbox" style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:4px 4px 4px 12px"><span><b>${pend}</b> Ergebnisse noch nicht in der Tabelle</span><button class="pri" data-a="v-sync" style="flex:0 0 auto;min-height:36px">Übernehmen</button></div>`;
  const chips = [['suspect', `Verdacht (${sus.length})`], ['rare', `Selten (${rare.length})`], ['open', `Offen (${all.length - done})`], ['bad', `Falsch/unsicher (${n.bad + n.uns})`], ['all', 'Alle']];
  h += `<div class="sticky"><div class="chips">${chips.map(([k, l]) => `<button class="${rvFilter === k ? 'pri' : ''}" data-a="v-f" data-f="${k}">${l}</button>`).join('')}</div></div>`;
  let list;
  if (rvFilter === 'suspect') {
    if (!sus.length) return h + '<p class="empty">Keine Kästchen mit gleicher oder ähnlicher Teilenummer.</p>';
    h += '<p class="mut" style="font-size:14px">Diese Kästchen haben laut Tabelle dieselbe oder eine ähnliche Teilenummer. Vergleiche die Fotos – meist ist eins falsch eingetragen.</p>';
    return h + sus.slice(0, rvShown).map(g => `<div class="rvgroup">${g.map(b => rvCard(b, true)).join('')}</div>`).join('') + (sus.length > rvShown ? '<button class="wide" data-a="v-more">Mehr anzeigen</button>' : '');
  }
  if (rvFilter === 'rare') {
    if (Object.keys(S.sets).length < SU_MIN_SETS) return h + `<p class="empty">Erst ab ${SU_MIN_SETS} erfassten Sets.</p>`;
    if (!rare.length) return h + '<p class="empty">Alle Kästchen kommen in deinen Sets vor.</p>';
    h += `<p class="mut" style="font-size:14px">Diese Teilenummern kommen in keinem oder kaum einem deiner ${Object.keys(S.sets).length} Sets vor. Oft ist eine falsche Variante eingetragen – oder sie stammen aus einem noch nicht erfassten Set.</p>`;
    return h + rare.slice(0, rvShown).map(b => rvCard(b)).join('') + (rare.length > rvShown ? '<button class="wide" data-a="v-more">Mehr anzeigen</button>' : '');
  }
  list = all.slice().sort(boxSort).filter(b => rvFilter === 'all' || (rvFilter === 'open' ? !R.res[b] : R.res[b] && R.res[b].v !== 'ok'));
  if (!list.length) return h + `<p class="empty">${rvFilter === 'open' ? 'Alles geprüft.' : 'Nichts in dieser Auswahl.'}</p>`;
  return h + list.slice(0, rvShown).map(b => rvCard(b)).join('') + (list.length > rvShown ? `<button class="wide" data-a="v-more">Weitere ${Math.min(40, list.length - rvShown)} anzeigen</button>` : '');
}

/* ---------- Vorbereiten: Fotos aus Drive + Referenzbilder ---------- */
function rvSortPhotos(files) {
  const rank = n => /^\d+\.jpg$/.test(n) ? 0 : /^\d+\.jpe?g$/i.test(n) ? 1 : /_alt_/.test(n) ? 3 : 2;
  const by = {};
  for (const f of files) { const m = /^(\d+)(?=[._\- ]|$)/.exec(f.name); if (!m) continue; (by[String(+m[1])] ??= []).push(f); }
  for (const b in by) by[b].sort((x, y) => rank(x.name) - rank(y.name) || y.updated.localeCompare(x.updated));
  return by;
}
async function rvPrepare() {
  if (!navigator.onLine) { toast('Vorbereiten geht nur mit Internet'); return; }
  const R = RV(), B = S.locs.boxes || {};
  const setP = t => { const e = $('#rvprog'); if (e) e.textContent = t; };
  try {
    rvBusy = 'Lade Fotoliste …'; render();
    const files = (await gs({ action: 'photos' })).files || [];
    R.photos = rvSortPhotos(files); save('review');
    const want = Object.keys(B).filter(b => B[b].parts).flatMap(b => (R.photos[b] || []).slice(0, 3));
    const todo = [];
    for (const f of want) if (!(await idb.get('rv:' + f.id))) todo.push(f);
    rvBusy = `Lade ${todo.length} Fotos aus Drive …`; render();
    let done = 0, fail = 0;
    const work = async () => {
      while (todo.length) {
        const f = todo.shift();
        try {
          const r = await gs({ action: 'photo', id: f.id });
          const bin = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
          const s = await shrink(new Blob([bin], { type: r.mime || 'image/jpeg' }));
          await idb.set('rv:' + f.id, { type: 'image/jpeg', buf: await s.blob.arrayBuffer() });
        } catch (e) { fail++; }
        done++; setP(`${done} geladen${fail ? `, ${fail} Fehler` : ''}`);
      }
    };
    await Promise.all([work(), work(), work()]);
    rvBusy = 'Lade Referenzbilder …'; render();
    const parts = [...new Set(Object.values(B).flatMap(x => splitParts(x.parts)))].filter(p => !R.refs[p]);
    for (let i = 0; i < parts.length; i += 50) {
      const chunk = parts.slice(i, i + 50);
      try {
        const j = await api(`/parts/?part_nums=${encodeURIComponent(chunk.join(','))}&page_size=100`);
        for (const x of j.results || []) if (x.part_img_url) R.refs[norm(x.part_num)] = x.part_img_url;
      } catch (e) { if (/Schlüssel/.test(e.message)) throw e; }
      setP(`${Math.min(i + 50, parts.length)} von ${parts.length} Teilenummern`);
      if (i + 50 < parts.length) await sleep(1100);
    }
    const urls = [...new Set(Object.values(R.refs))];
    let k = 0; const w2 = async () => { while (urls.length) { const u = urls.shift(); try { await fetch(u, { mode: 'no-cors' }); } catch (e) {} setP(`Bilder ${++k} gespeichert`); } };
    await Promise.all([w2(), w2(), w2(), w2()]);
    R.prepared = { at: new Date().toISOString(), photos: Object.values(R.photos).flat().length, refs: Object.keys(R.refs).length };
    save('review');
    toast(fail ? `Vorbereitet – ${fail} Fotos fehlgeschlagen, bitte nochmal` : 'Vorbereitet – Prüfen geht jetzt offline');
  } catch (e) {
    toast((e.step ? e.step + ': ' : '') + e.message);
    if (/Unbekannte Aktion/.test(e.message)) toast('Skript veraltet – bitte aktualisieren');
  }
  rvBusy = ''; render();
}

/* ---------- Ergebnisse in die Tabelle (nur Notiz) ---------- */
async function rvSync() {
  if (!navigator.onLine) { toast('Übernehmen geht nur mit Internet'); return; }
  const R = RV(), B = S.locs.boxes || {};
  const todo = Object.entries(R.res).filter(([b, r]) => r.v !== 'ok' && !r.synced && B[b] && B[b].parts);
  if (!await ask(`<h3>${todo.length} Ergebnisse übernehmen?</h3><p class="mut" style="font-size:14px">In der Tabelle bekommt jedes dieser Kästchen die Notiz „Prüfung: falsch …“ bzw. „unsicher …“. Die Teilenummern bleiben unverändert – korrigieren kannst du sie danach über „Erfassen“ oder „Zusammengeführt …“.</p>`, 'Übernehmen')) return;
  let ok = 0, err = [];
  for (const [b, r] of todo) {
    const cur = B[b], base = String(cur.note || '').replace(/;?\s*Prüfung:[^;]*/g, '').trim();
    const tag = `Prüfung: ${r.v === 'bad' ? 'falsch' : 'unsicher'}${r.note ? ' – ' + r.note : ''}`;
    const note = [base, tag].filter(Boolean).join('; ');
    try {
      await gs({ action: 'write', client: 'pruefen', box: b, parts: cur.parts, name: cur.name, note, expect: cur.parts });
      cur.note = note; r.synced = new Date().toISOString(); ok++;
    } catch (e) { err.push(`${b}: ${e.message}`); }
  }
  save('locs'); save('review'); render();
  if (err.length) await ask(`<h3>${ok} übernommen, ${err.length} Fehler</h3>${warnHTML(err)}`, 'OK'); else toast(`${ok} Ergebnisse in der Tabelle vermerkt`);
}

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a^="v-"]'); if (!el) return;
  const a = el.dataset.a, b = el.dataset.b, R = RV();
  if (a === 'v-prep') return rvPrepare();
  if (a === 'v-sync') return rvSync();
  if (a === 'v-f') { rvFilter = el.dataset.f; rvShown = 40; render(); scrollTo(0, 0); return; }
  if (a === 'v-more') { rvShown += 40; render(); return; }
  if (a === 'v-next') { const n = (R.photos[b] || []).length; (R.pick ||= {})[b] = (((R.pick[b] || 0) + 1) % n); save('review'); render(); return; }
  const v = { 'v-ok': 'ok', 'v-bad': 'bad', 'v-uns': 'uns' }[a];
  if (v) {
    const cur = R.res[b];
    if (cur && cur.v === v) delete R.res[b];
    else R.res[b] = { v, note: cur && v !== 'ok' ? cur.note || '' : '', at: new Date().toISOString(), parts: (S.locs.boxes[b] || {}).parts };
    save('review');
    const y = el.closest('.rv').getBoundingClientRect().top;
    render();
    const nb = $('#rv-' + CSS.escape(b)); if (nb) scrollBy(0, nb.getBoundingClientRect().top - y);
    if (v !== 'ok') { const i = document.querySelector(`.rvnote[data-b="${CSS.escape(b)}"]`); if (i && !i.value) i.focus(); }
  }
});
document.addEventListener('input', ev => { if (ev.target.classList && ev.target.classList.contains('rvnote')) { const r = RV().res[ev.target.dataset.b]; if (r) { r.note = ev.target.value; r.synced = null; save('review'); } } });

'use strict';
/* =========================================================
   Kästchen-Ansicht und Sicherung nach Google Drive
   ========================================================= */

/* ---------- Kästchen ---------- */
let lastFrom = '';
addEventListener('hashchange', e => { try { lastFrom = new URL(e.oldURL).hash; } catch (x) { lastFrom = ''; } });

/* ---------- Plätze P1–P12: Sammelkästchen vor dir, je ein Set ---------- */
const SLOTS = Array.from({ length: 12 }, (_, i) => 'P' + (i + 1));
const slotOf = num => SLOTS.find(p => S.slots[p] === num) || null;
const activeSlots = () => SLOTS.filter(p => S.slots[p] && S.sets[S.slots[p]]);
const slotSort = (a, b) => +a.slice(1) - +b.slice(1);

function boxNeeds(onlySlots) {
  const need = {};
  for (const s of Object.values(S.sets)) {
    if (s.bagged || (onlySlots && !slotOf(s.num))) continue;
    for (const it of s.items) {
      if (it.done || it.found >= it.qty) continue;
      for (const b of locate(it).boxes) { const n = (need[b] ??= { n: 0, sets: new Set() }); n.n += it.qty - it.found; n.sets.add(s.num); }
    }
  }
  return need;
}

let allSetsInBoxes = false;
function vBoxes() {
  const act = activeSlots(), only = act.length && !allSetsInBoxes;
  const need = boxNeeds(only), top = Object.entries(need).sort((a, b) => b[1].n - a[1].n).slice(0, 40);
  const rec = (S.meta.recent || []).slice(0, 8);
  let h = `${moveBar()}<div class="row2"><input id="boxgo" inputmode="numeric" pattern="[0-9]*" placeholder="Kästchen-Nr." autocomplete="off" aria-label="Kästchennummer" style="font-size:22px;font-weight:700;text-align:center"><button class="pri" data-a="boxgo" style="flex:0 0 110px">Öffnen</button></div>`;
  h += `<div class="row2" style="margin:2px 0 0"><a class="btn" href="#review">Kästchen prüfen (Foto ↔ Teilenummer)</a></div>`;
  h += `<h3 class="sec">Plätze</h3><div class="slots">${SLOTS.map(p => {
    const s = S.sets[S.slots[p]];
    if (!s) return `<a class="slot free" href="#slot/${p}"><b>${p}</b><span>frei</span></a>`;
    const t = tot(s), g = fnd(s);
    return `<a class="slot" href="#slot/${p}"><b>${p}</b><span class="bagno">${esc(s.bag || '–')}</span><span class="bar"><i style="width:${t ? Math.round(g / t * 100) : 0}%"></i></span></a>`;
  }).join('')}</div>${planCard()}`;
  if (rec.length) h += `<h3 class="sec">Zuletzt geöffnet</h3><div class="recent">${rec.map(b => `<a class="nr" href="#box/${esc(b)}">${esc(b)}</a>`).join('')}</div>`;
  h += `<div class="seg" style="margin-top:22px"><h3 class="sec" style="margin:0">Am meisten gesucht${only ? ' · Plätze' : ''}</h3>${act.length ? `<button class="link" data-a="p-all">${only ? 'alle Sets' : 'nur Plätze'}</button>` : ''}</div>`;
  if (!top.length) return h + `<p class="empty">${only ? 'Die Sets auf den Plätzen brauchen aus keinem Kästchen mehr etwas.' : 'Gerade braucht kein offenes Set etwas aus einem Kästchen.'}</p>`;
  return h + top.map(([b, x]) => `<a class="brow" href="#box/${esc(b)}"><span class="nr">${esc(b)}</span><span class="nm">${esc(S.locs.labels[b] || (S.locs.boxes && S.locs.boxes[b] && S.locs.boxes[b].parts) || '')}</span><span class="cnt">${fmt(x.n)} Teile<small>${fmt(x.sets.size)} ${x.sets.size === 1 ? 'Set' : 'Sets'}</small></span></a>`).join('');
}

function vSlot(p) {
  const cur = S.sets[S.slots[p]];
  let h = '';
  if (cur) {
    const t = tot(cur), g = fnd(cur);
    h += `<div class="seth"><span class="slotbig">${esc(p)}</span><div><h2>${esc(cur.name)}</h2><div class="mut" style="font-size:13px"><span class="bagno">${esc(cur.bag || '–')}</span> ${fmt(g)} von ${fmt(t)} Teilen</div></div></div>
      <div class="row2"><a class="btn" href="#set/${encodeURIComponent(cur.num)}">Set öffnen</a><button data-a="p-free" data-p="${p}">Platz freigeben</button></div>
      <h3 class="sec">Anderes Set auf ${esc(p)} legen</h3>`;
  } else h += `<p class="mut">Welches Set kommt auf ${esc(p)}?</p>`;
  const rank = cur ? [] : slotRanking(), info = Object.fromEntries(rank.map(e => [e.id, e]));
  const list = Object.values(S.sets).filter(s => !s.bagged && !s.separate && !slotOf(s.num)).sort((a, b) => cur ? bagNo(a.bag) - bagNo(b.bag) : rank.findIndex(e => e.id === a.num) - rank.findIndex(e => e.id === b.num));
  if (!list.length) return h + '<p class="empty">Alle offenen Sets liegen schon auf einem Platz.</p>';
  if (!cur && rank.length && rank[0].parts) h += `<p class="mut" style="margin:0 0 4px;font-size:13px">Sortiert nach Teilen, die das Set aus den Kästchen holen kann – Kästchen, die die anderen Plätze auch brauchen, zählen mehr.</p>`;
  return h + list.map((s, k) => { const t = tot(s), g = fnd(s), e = info[s.num]; return `<button class="cand" style="flex-direction:row;align-items:center;gap:10px;width:100%;margin:4px 0${!cur && k === 0 && e && e.parts ? ';border:2px solid var(--ink)' : ''}" data-a="p-set" data-p="${p}" data-s="${esc(s.num)}"><span class="bagno" style="font-size:15px">${esc(s.bag || '–')}</span><span class="nm" style="flex:1">${!cur && k === 0 && e && e.parts ? '<b>Vorschlag:</b> ' : ''}${esc(s.name)}${e ? `<br><small class="mut">${evInfo(e)}</small>` : ''}</span><span class="mut" style="font-size:13px">${t ? Math.round(g / t * 100) : 0} %</span></button>`; }).join('');
}

let boxColor = { box: null, color: null };
function vBox(box) {
  box = String(+box || box);
  const rc = (S.meta.recent || []).filter(b => b !== box); rc.unshift(box); S.meta.recent = rc.slice(0, 8); save('meta');
  const info = (S.locs.boxes || {})[box];
  const rows = [];
  for (const s of Object.values(S.sets)) {
    if (s.bagged) continue;
    s.items.forEach((it, i) => { const L = locate(it); if (L.boxes.includes(box)) rows.push({ s, it, i, L, p: slotOf(s.num) }); });
  }
  const act = activeSlots().length;
  const onP = rows.filter(x => !act || x.p), offP = act ? rows.filter(x => !x.p) : [];
  const open = onP.filter(x => !x.it.done), need = open.reduce((a, x) => a + Math.max(0, x.it.qty - x.it.found), 0);
  const nDone = onP.length - open.length;
  const parts = new Set(rows.map(x => x.it.part));
  const pic = rows.find(x => x.it.img && !x.L.printed) || rows.find(x => x.it.img);
  const sorter = (a, b) => a.it.color.localeCompare(b.it.color) || (a.p && b.p ? slotSort(a.p, b.p) : bagNo(a.s.bag) - bagNo(b.s.bag)) || a.it.part.localeCompare(b.it.part);
  const steps = boxMode() === 'steps' && onP.length > 0;
  let h = `${moveBar()}${waveBar(box)}<div class="seth">${pic ? img(pic.it.img) : ''}<div style="flex:1;min-width:0"><h2>${esc(info && info.name || S.locs.labels[box] || 'Kästchen ' + box)}</h2><div class="mut" style="font-size:13px">${info && info.parts ? esc(info.parts) : 'nicht in der Tabelle belegt'}</div></div>${info && info.parts ? `<button data-a="m-ask" data-b="${esc(box)}" style="flex:0 0 auto;min-height:36px;align-self:center">Umziehen</button>` : ''}</div>
    <div class="seg"><span><b>${fmt(need)} Teile</b> <span class="mut">für ${fmt(new Set(open.map(x => x.s.num)).size)} ${act ? 'Plätze' : 'Sets'}</span></span>${steps ? '' : nDone ? `<button class="link" data-a="hide">${hideDone ? `${nDone} erledigte zeigen` : 'Erledigte ausblenden'}</button>` : ''}</div>`;
  const rowHTML = ({ s, it, i, L, p }) => {
    const extra = [];
    if (parts.size > 1) extra.push(esc(it.part));
    if (L.boxes.length > 1) extra.push('auch ' + L.boxes.filter(b => b !== box).map(esc).join(', '));
    if (L.fuzzy) extra.push(L.via ? `Variante prüfen (${esc(L.via)})` : 'Variante prüfen');
    /* Bedruckt: Teilebild statt Platznummer links, Platz/Beutel kommt in die Textzeile */
    if (L.printed) return itemRow(it, i, `data-s="${esc(s.num)}"`, img(it.img), `<b>${esc(p || s.bag || '–')}</b> · ${p ? `${esc(s.bag || '')} · ` : ''}${esc(s.name)}${extra.length ? ' · ' + extra.join(' · ') : ''}`);
    const left = p ? `<span class="slotbig">${esc(p)}</span>` : `<span class="bagbig">${esc(s.bag || '–')}</span>`;
    return itemRow(it, i, `data-s="${esc(s.num)}"`, left, `${p ? `<b>${esc(s.bag || '')}</b> · ` : ''}${esc(s.name)}${extra.length ? ' · ' + extra.join(' · ') : ''}`);
  };
  const group = list => { let out = '', last = null; for (const x of list) { if (x.it.color !== last) { last = x.it.color; out += `<div class="gh"><span class="sw big" style="background:#${esc(x.it.rgb)}"></span><b>${cnLong(x.it.color)}</b></div>`; } out += rowHTML(x); } return out; };
  const modeLink = onP.length ? `<div class="row2" style="margin:6px 0 0;justify-content:flex-end"><button class="link" data-a="st-mode">${steps ? 'Alle Zeilen als Liste' : 'Nach Farben verteilen'}</button></div>` : '';
  if (steps) {
    h += stepView(box, onP, parts, rowHTML) + modeLink;
    const offOpen = offP.filter(x => !x.it.done);
    if (offOpen.length) h += `<details><summary>Andere Sets ohne Platz (${new Set(offOpen.map(x => x.s.num)).size})</summary>${group(offOpen.sort(sorter))}</details>`;
    return h;
  }
  h += modeLink;
  if (boxColor.box !== box) boxColor = { box, color: null };
  const sel = boxColor.color, cpart = new Map();
  for (const x of onP) { if (!cpart.has(x.it.part)) cpart.set(x.it.part, []); cpart.get(x.it.part).push(x); }
  const cblocks = [...cpart].map(([part, xs]) => ({ part, name: xs[0].it.name, prt: xs[0].L.printed, cs: colorNeeds(xs) })).filter(b => b.cs.length).sort((a, b) => a.part.localeCompare(b.part));
  if (cblocks.length) {
    const nc = new Set(cblocks.flatMap(b => b.cs.map(c => c.color))).size;
    h += `<h3 class="sec">Gesuchte Farben</h3><p class="mut" style="margin:0 0 6px;font-size:14px">${nc === 1 ? 'Nur diese eine Farbe wird gebraucht.' : 'Nur diese Farben werden gebraucht. Antippen zeigt nur diese Farbe.'} Alle anderen Farben bleiben im Kästchen.</p>`;
    for (const b of cblocks) h += `${cblocks.length > 1 ? `<div class="mut" style="font-size:13px;margin:8px 0 4px"><b>${esc(b.part)}</b> · ${esc(b.name)}${b.prt ? ' · ' + PRT : ''}</div>` : ''}<div class="cgrid">${b.cs.map(c => colorCard(c, `data-a="bc" data-c="${esc(c.color)}"`, c.color === sel)).join('')}</div>`;
    if (sel) h += `<div class="row2" style="margin:8px 0 0"><button data-a="bc" data-c="">Alle Farben zeigen</button></div>`;
  }
  const shown = onP.filter(x => (!hideDone || !x.it.done) && (!sel || x.it.color === sel)).sort(sorter);
  if (!shown.length) h += `<p class="empty">${onP.length ? 'Für die Plätze ist aus diesem Kästchen alles verteilt.' : act ? 'Kein Set auf den Plätzen braucht etwas aus diesem Kästchen.' : 'Kein offenes Set braucht etwas aus diesem Kästchen.'}</p>`;
  h += group(shown);
  const offOpen = offP.filter(x => !x.it.done);
  if (offOpen.length) h += `<details><summary>Andere Sets ohne Platz (${new Set(offOpen.map(x => x.s.num)).size})</summary>${group(offOpen.sort(sorter))}</details>`;
  return h;
}

/* ---------- Verteilen nach Farbe: eine Farbe nach der anderen ----------
   Gruppe = Farbe (bedruckte Teile: Teil + Farbe, kommen zum Schluss). Ein Tipp verteilt die ganze Farbe. */
const boxMode = () => S.settings.boxMode === 'list' ? 'list' : 'steps';
let boxStep = { box: null, key: null };
function stepGroups(rows) {
  const m = new Map();
  for (const x of rows) {
    if (x.it.done || x.it.found >= x.it.qty || x.it.kind === 'fig') continue;
    const k = x.L.printed ? x.it.part + '|' + x.it.color : x.it.color;
    const g = m.get(k) || { key: k, color: x.it.color, rgb: x.it.rgb, img: '', printed: !!x.L.printed, part: x.it.part, name: x.it.name, n: 0, rows: [] };
    g.n += x.it.qty - x.it.found; if (!g.img && x.it.img) g.img = x.it.img; g.rows.push(x);
    m.set(k, g);
  }
  const out = [...m.values()].sort((a, b) => a.printed - b.printed || b.n - a.n || a.color.localeCompare(b.color));
  const plain = out.filter(g => !g.printed);
  for (const g of out) {
    g.rows.sort((a, b) => (a.p && b.p ? slotSort(a.p, b.p) : a.p ? -1 : b.p ? 1 : bagNo(a.s.bag) - bagNo(b.s.bag)));
    g.like = g.printed ? [] : plain.filter(o => similarColor(g, o)).map(o => o.color);
  }
  return out;
}
function stepView(box, rows, parts, rowHTML) {
  const gs = stepGroups(rows);
  if (boxStep.box !== box) boxStep = { box, key: null };
  if (!gs.length) {
    return `<div class="okbox" style="font-size:16px;margin-top:14px"><b>Alles verteilt.</b> Aus diesem Kästchen braucht ${activeSlots().length ? 'kein Platz' : 'kein offenes Set'} mehr etwas.${waveBar(box) ? ' Oben auf „Kästchen fertig“ tippen.' : ''}</div>${waveBar(box) ? '' : '<div class="row2"><a class="btn pri" href="#now">Zurück zu „Jetzt“</a></div>'}`;
  }
  let k = gs.findIndex(g => g.key === boxStep.key); if (k < 0) k = 0;
  const g = gs[k]; boxStep.key = g.key;
  const nm = CN[g.color] || esc(g.color);
  const u = hist.undo[hist.undo.length - 1];
  let h = `<div class="stephd"><span><b>Farbe ${k + 1} von ${gs.length}</b> <span class="mut">· noch ${fmt(gs.reduce((a, x) => a + x.n, 0))} Teile</span></span>${u ? `<button class="link" data-a="undo" style="min-height:36px" aria-label="Rückgängig: ${esc(u.label)}">↶ Rückgängig</button>` : ''}</div>`;
  h += `<div class="stepdots">${gs.map((x, i) => `<button class="${i === k ? 'on' : ''}" data-a="st-go" data-k="${esc(x.key)}" style="background:#${esc(x.rgb)}" aria-label="${esc(CN[x.color] || x.color)}"></button>`).join('')}</div>`;
  h += `<div class="stcard">${g.img ? `<img src="${esc(g.img)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'kein Bild'}))">` : '<div class="ph">kein Bild</div>'}<div style="min-width:0">
    <div class="stn">${fmt(g.n)}× ${nm}</div>${CN[g.color] ? `<small class="mut">${esc(g.color)}</small>` : ''}<i class="stsw" style="background:#${esc(g.rgb)}"></i>
    ${g.printed ? `<div style="font-size:13px"><b>${esc(g.part)}</b> · ${esc(g.name)}<br>${PRT}</div>` : parts.size > 1 ? `<div class="mut" style="font-size:13px">${[...new Set(g.rows.map(x => x.it.part))].map(esc).join(', ')}</div>` : ''}
    ${g.like.length ? `<span class="clike">ähnlich wie ${g.like.map(x => CN[x] || esc(x)).join(', ')} – genau vergleichen</span>` : ''}</div></div>`;
  h += `<h3 class="sec" style="margin-top:14px">Wohin</h3>`;
  h += g.rows.map(({ s, it, i, L, p }) => {
    const extra = [];
    if (L.boxes.length > 1) extra.push('auch ' + L.boxes.filter(b => b !== box).map(esc).join(', '));
    if (L.fuzzy) extra.push(L.via ? `Variante prüfen (${esc(L.via)})` : 'Variante prüfen');
    if (parts.size > 1 && !g.printed) extra.unshift(esc(it.part));
    return `<div class="stl">${p ? `<span class="slotbig">${esc(p)}</span>` : `<span class="bagbig">${esc(s.bag || '–')}</span>`}
      <div style="min-width:0"><div class="q">${fmt(it.qty - it.found)}<small>${it.found ? ` von ${it.qty}` : ''}</small></div><div class="nm mut">${p ? `<b>${esc(s.bag || '')}</b> · ` : ''}${esc(s.name)}${extra.length ? ' · ' + extra.join(' · ') : ''}</div></div>
      <button data-a="done" data-s="${esc(s.num)}" data-i="${i}" aria-label="Diese Zeile fertig">✓</button></div>`;
  }).join('');
  h += `<p class="mut" style="font-size:13px;margin:8px 0 0">Weniger da? ✓ in der Zeile lange drücken.</p>`;
  h += `<div class="stbar"><button data-a="st-prev" aria-label="vorherige Farbe" ${gs.length < 2 ? 'disabled' : ''}>‹</button><button class="pri go" data-a="st-all" data-k="${esc(g.key)}">Alle ${fmt(g.n)} verteilt ✓</button><button data-a="st-next" aria-label="Farbe überspringen" ${gs.length < 2 ? 'disabled' : ''}>›</button></div>`;
  return h;
}
function stepRowsNow(box) {
  const rows = [];
  for (const s of Object.values(S.sets)) {
    if (s.bagged) continue;
    const p = slotOf(s.num); if (activeSlots().length && !p) continue;
    s.items.forEach((it, i) => { const L = locate(it); if (L.boxes.includes(box)) rows.push({ s, it, i, L, p }); });
  }
  return stepGroups(rows);
}
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a^="st-"]'); if (!el) return;
  const a = el.dataset.a, r = route(); if (r.v !== 'box') return;
  const box = String(+r.id || r.id);
  if (a === 'st-mode') { S.settings.boxMode = boxMode() === 'steps' ? 'list' : 'steps'; save('settings'); render(); return; }
  const gs = stepRowsNow(box); if (!gs.length) { render(); return; }
  let k = gs.findIndex(g => g.key === boxStep.key); if (k < 0) k = 0;
  if (a === 'st-go') { boxStep = { box, key: el.dataset.k }; render(); scrollTo(0, 0); return; }
  if (a === 'st-prev' || a === 'st-next') { boxStep = { box, key: gs[(k + (a === 'st-next' ? 1 : gs.length - 1)) % gs.length].key }; render(); scrollTo(0, 0); return; }
  if (a === 'st-all') {
    const g = gs.find(x => x.key === el.dataset.k); if (!g) { render(); return; }
    const nextG = gs.filter(x => x.key !== g.key)[gs.indexOf(g) % Math.max(1, gs.length - 1)];
    const multi = g.rows.map(({ s, it, i }) => { const before = { found: it.found, done: it.done }; it.found = it.qty; it.done = true; return { s: s.num, i, before, after: { found: it.qty, done: true } }; });
    hist.undo.push({ multi, label: `${fmt(g.n)}× ${CN[g.color] || g.color} verteilt` });
    if (hist.undo.length > 200) hist.undo.shift();
    hist.redo = [];
    boxStep = { box, key: nextG ? nextG.key : null };
    save('sets'); render(); scrollTo(0, 0);
    if (navigator.vibrate) navigator.vibrate(20);
    return;
  }
});

document.addEventListener('click', async ev => {
  const bc = ev.target.closest('[data-a="bc"]');
  if (bc) { boxColor.color = bc.dataset.c && bc.dataset.c !== boxColor.color ? bc.dataset.c : null; render(); return; }
  const el = ev.target.closest('[data-a^="p-"]'); if (!el) return;
  const a = el.dataset.a, p = el.dataset.p;
  if (a === 'p-all') { allSetsInBoxes = !allSetsInBoxes; render(); return; }
  if (a === 'p-free') {
    const s = S.sets[S.slots[p]];
    if (!await ask(`<h3>${esc(p)} freigeben?</h3><p>Vorher den Inhalt von ${esc(p)} in den Beutel <b>${esc(s ? s.bag : '')}</b> kippen.</p>`, 'Gekippt – freigeben')) return;
    delete S.slots[p]; save('slots'); toast(`${p} ist frei`); render(); return;
  }
  if (a === 'p-set') {
    const s = S.sets[el.dataset.s]; if (!s) return;
    const old = S.sets[S.slots[p]];
    if (old && !await ask(`<h3>${esc(p)} umstellen?</h3><p>Erst den Inhalt von ${esc(p)} in den Beutel <b>${esc(old.bag || '')}</b> (${esc(old.name)}) kippen.</p><p>Danach liegt dort <b>${esc(s.bag || '')}</b> ${esc(s.name)}.</p>`, 'Gekippt – umstellen')) return;
    S.slots[p] = s.num; save('slots'); toast(`${s.bag || s.num} liegt auf ${p}`); location.hash = '#box'; return;
  }
  if (a === 'p-auto') {
    const s = S.sets[el.dataset.s], free = SLOTS.find(x => !S.sets[S.slots[x]]);
    if (!s) return; if (!free) { toast('Alle 12 Plätze sind belegt'); return; }
    S.slots[free] = s.num; save('slots'); toast(`${s.bag || s.num} liegt auf ${free}`); render(); return;
  }
});

/* ---------- Lineal (1 L = 1 Noppe = 8 mm), einmal am Gerät kalibrieren ---------- */
let rulerCal = false;
function vRuler() {
  const k = S.settings.pxmm || 6.0, u = 8 * k, off = 14;
  let t = '';
  for (let i = 0; i <= 24; i++) {
    t += `<div class="tk M" style="top:${off + i * u}px"><span>${i}</span></div><div class="tk h" style="top:${off + (i + .5) * u}px"></div>`;
  }
  return `<div class="ruler"><div class="rscale">${rulerCal ? `<div class="band" style="top:${off}px;height:${4 * u}px"></div>` : ''}${t}</div>
    <div class="rside">${rulerCal
      ? `<b>Kalibrieren</b><p>Einen <b>1×4-Stein</b> (oder 2×4, lange Seite) flach auf den gelben Balken legen, Ende an der 0-Linie. Mit − / + angleichen, bis er genau bei 4 endet.</p>
         <div class="row2"><button data-a="r-minus" aria-label="kleiner">−</button><button data-a="r-plus" aria-label="größer">+</button></div>
         <div class="row2"><button data-a="r-minus2" aria-label="viel kleiner">−−</button><button data-a="r-plus2" aria-label="viel größer">++</button></div>
         <button class="pri wide" data-a="r-cal">Fertig</button>`
      : `<p>Teil flach auflegen, ein Ende an die <b>0-Linie</b>. Zahl am anderen Ende = Länge in <b>L</b> bzw. <b>Noppen</b>.</p>
         <p class="mut" style="font-size:14px">Halbe Striche = ½ L (z. B. Achsen mit Stopper).</p>
         <p class="mut" style="font-size:13px">${S.settings.pxmm ? 'Kalibriert.' : 'Noch nicht kalibriert – Werte ungefähr.'}</p>
         <button class="wide" data-a="r-cal">${S.settings.pxmm ? 'Neu kalibrieren' : 'Jetzt kalibrieren'}</button>`}</div></div>`;
}
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a^="r-"]'); if (!el) return;
  const a = el.dataset.a, k = S.settings.pxmm || 6.0;
  if (a === 'r-cal') { rulerCal = !rulerCal; if (!rulerCal) { S.settings.pxmm = k; save('settings'); toast('Lineal gespeichert'); } render(); return; }
  const f = { 'r-minus': 0.996, 'r-plus': 1.004, 'r-minus2': 0.98, 'r-plus2': 1.02 }[a];
  if (f) { S.settings.pxmm = Math.round(k * f * 1000) / 1000; render(); }
});

/* ---------- Sicherung ---------- */
async function sha256(str) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const summary = sets => { const v = Object.values(sets || {}); return { sets: v.length, found: v.reduce((a, s) => a + fnd(s), 0), total: v.reduce((a, s) => a + tot(s), 0), bagged: v.filter(s => s.bagged).length }; };
const sumTxt = x => `${fmt(x.sets)} Sets · ${fmt(x.found)} von ${fmt(x.total)} Teilen gefunden · ${fmt(x.bagged)} eingebeutelt`;

const autoOn = () => S.settings.autoBackup !== false && !!(S.settings.scriptUrl && S.settings.token);
function backupBar() {
  const m = S.meta || {}, lb = m.lastBackup;
  if (S.damaged) return `<div class="errbox"><b>${S.damaged} Sets im Gerätespeicher sind beschädigt.</b> Nichts abhaken und unter <a href="#settings">Mehr</a> eine Sicherung wiederherstellen.</div>`;
  if (!Object.keys(S.sets).length || (!m.changes && lb)) return '';
  const failed = m.lastAuto && !m.lastAuto.ok && autoOn();
  if (autoOn() && !failed && lb && Date.now() - Date.parse(lb.at) < 24 * 3600e3) return '';
  return `<div class="warnbox" style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:4px 4px 4px 12px"><span>${failed ? 'Automatische Sicherung fehlgeschlagen' : m.changes ? `<b>${fmt(m.changes)}</b> Änderungen nicht gesichert` : 'Noch nie gesichert'}</span><button class="pri" data-a="b-save" style="flex:0 0 auto;min-height:36px">Sichern</button></div>`;
}

/* Skriptversion prüfen (einmal täglich, still) */
const SCRIPT_NEEDED = 6;
async function checkScript(force) {
  if (!navigator.onLine || !S.settings.scriptUrl || !S.settings.token) return;
  const m = S.meta.script;
  if (!force && m && Date.now() - Date.parse(m.at) < 24 * 3600e3) return;
  try { const j = await gs({ action: 'ping' }); S.meta.script = { version: j.version || 0, at: new Date().toISOString() }; save('meta'); }
  catch (e) { return; }
  const r = route(); if (r.v === 'scan' || r.v === 'settings') { const ae = document.activeElement; if (!(ae && /INPUT|TEXTAREA/.test(ae.tagName))) render(); }
}
const scriptOld = () => S.meta.script && S.meta.script.version < SCRIPT_NEEDED;
const scriptWarn = () => scriptOld() ? `<div class="warnbox">Das Skript in der Google-Tabelle ist veraltet (v${esc(S.meta.script.version)}, nötig: v${SCRIPT_NEEDED}). Bitte aktualisieren – Anleitung in der README im Repo.</div>` : '';
setTimeout(() => checkScript(false), 5000);
addEventListener('online', () => setTimeout(() => checkScript(false), 4000));

/* Automatische Sicherung: sobald online, Änderungen da sind und 2 Min. Ruhe war – höchstens alle 20 Min. */
let autoBusy = false;
async function autoBackup() {
  const m = S.meta;
  if (autoBusy || !autoOn() || !navigator.onLine || !m || !m.changes || S.damaged || document.visibilityState !== 'visible') return;
  // nicht während gerade ein Kästchen oder Umzug gespeichert wird (Netz im Keller ist knapp, Tabelle wäre gesperrt)
  if ((typeof saveBusy !== 'undefined' && saveBusy) || (typeof mvBusy !== 'undefined' && mvBusy)) return;
  const now = Date.now();
  if (m.lastBackup && now - Date.parse(m.lastBackup.at) < 20 * 60e3) return;
  if (m.changedAt && now - Date.parse(m.changedAt) < 2 * 60e3) return;
  autoBusy = true;
  try { await doBackup('auto', true); m.lastAuto = { at: new Date().toISOString(), ok: true }; }
  catch (e) { m.lastAuto = { at: new Date().toISOString(), ok: false, err: (e.step ? e.step + ': ' : '') + e.message }; }
  save('meta'); autoBusy = false;
  const r = route(), ae = document.activeElement;
  if ((r.v === 'sets' || r.v === 'settings') && !(ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) render();
}
setInterval(autoBackup, 60e3);
addEventListener('online', () => setTimeout(autoBackup, 3000));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(autoBackup, 3000); });
setTimeout(autoBackup, 8000);

async function doBackup(label, silent) {
  const data = JSON.stringify({ app: 'lego-lager', v: 2, at: new Date().toISOString(), version: VERSION, settings: { sheetId: S.settings.sheetId, label: S.settings.label }, sets: S.sets, slots: S.slots, review: { res: (S.review || {}).res || {} } });
  const sha = await sha256(data), sm = summary(S.sets), changes = S.meta.changes || 0;
  const r = await gs({ action: 'backup', client: 'app', data, sha, label });
  if (r.sha !== sha) throw Object.assign(new Error('Gegenprüfung der Sicherung fehlgeschlagen'), { step: 'gegenpruefung' });
  // nur die Änderungen bis zum Start der Sicherung gelten als gesichert
  S.meta.changes = Math.max(0, (S.meta.changes || 0) - changes);
  S.meta.lastBackup = { at: new Date().toISOString(), name: r.name, url: r.url, size: r.size, sha, ...sm };
  save('meta');
  if (!silent) toast('Gesichert');
  return r;
}

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a^="b-"]'); if (!el) return;
  const a = el.dataset.a;
  if (a === 'b-save') {
    if (!navigator.onLine) { toast('Sichern geht nur mit Internet'); return; }
    const sm = summary(S.sets);
    if (!await ask(`<h3>Fortschritt sichern?</h3><p>${sumTxt(sm)}</p><p class="mut">Wird als neue Datei im Drive-Ordner „Lego-Lager Sicherungen“ abgelegt. Ältere Sicherungen bleiben erhalten.</p>`, 'Jetzt sichern')) return;
    el.disabled = true; el.textContent = 'Sichere …';
    try { await doBackup(); }
    catch (e) { await ask(`<h3>Sicherung fehlgeschlagen</h3><div class="errbox"><b>${esc(e.step || 'Fehler')}</b>: ${esc(e.message)}</div><p class="mut">${/Aktion/.test(e.message) ? 'Das Skript in der Tabelle ist noch die alte Version – bitte aktualisieren.' : 'Dein Stand auf dem iPhone ist unverändert.'}</p>`, 'OK'); }
    render(); return;
  }
  if (a === 'b-list') {
    const o = $('#bout'); o.innerHTML = '<p class="mut">Lade Liste …</p>';
    try {
      const r = await gs({ action: 'backups' });
      o.innerHTML = r.list.length ? r.list.map(f => `<button class="cand" style="grid-template-columns:1fr" data-a="b-pick" data-id="${esc(f.id)}"><span><b>${esc(tm(f.date))}</b><br><span class="mut">${esc(f.name)} · ${fmt(Math.round(f.size / 1024))} KB</span></span></button>`).join('') : '<p class="mut">Noch keine Sicherungen in Drive.</p>';
    } catch (e) { o.innerHTML = `<div class="errbox"><b>${esc(e.step || 'Fehler')}</b>: ${esc(e.message)}</div>`; }
    return;
  }
  if (a === 'b-pick') {
    const o = $('#bout');
    let j, r;
    try {
      r = await gs({ action: 'restore', id: el.dataset.id });
      if (r.sha !== await sha256(r.data)) throw Object.assign(new Error('Prüfsumme stimmt nicht – Sicherung unvollständig übertragen'), { step: 'pruefen' });
      j = JSON.parse(r.data);
      if (j.app !== 'lego-lager' || !j.sets || typeof j.sets !== 'object') throw Object.assign(new Error('Datei ist keine Lego-Lager-Sicherung'), { step: 'pruefen' });
      const bad = Object.values(j.sets).filter(s => !s || !Array.isArray(s.items));
      if (bad.length) throw Object.assign(new Error(bad.length + ' Sets in der Sicherung sind unvollständig'), { step: 'pruefen' });
    } catch (e) { o.innerHTML = `<div class="errbox"><b>${esc(e.step || 'Fehler')}</b>: ${esc(e.message)}</div>`; return; }
    const now = summary(S.sets), then = summary(j.sets), fewer = then.found < now.found;
    if (!await ask(`<h3>Sicherung wiederherstellen?</h3><p><b>Sicherung</b> (${esc(tm(j.at))}):<br>${sumTxt(then)}</p><p><b>Jetzt auf dem iPhone:</b><br>${sumTxt(now)}</p>
      ${fewer ? '<div class="warnbox">⚠︎ Die Sicherung enthält weniger gefundene Teile als der aktuelle Stand.</div>' : ''}
      <p class="mut">Vorher wird der aktuelle Stand als eigene Sicherung in Drive abgelegt („vor-Wiederherstellung“).</p>`, 'Wiederherstellen', 'warn')) return;
    o.innerHTML = '<p class="mut">Sichere aktuellen Stand …</p>';
    try { if (Object.keys(S.sets).length) await doBackup('vor-Wiederherstellung', true); }
    catch (e) { o.innerHTML = `<div class="errbox">Aktueller Stand konnte nicht gesichert werden (${esc(e.message)}). Wiederherstellung abgebrochen – nichts geändert.</div>`; return; }
    S.sets = j.sets; S.damaged = 0; assignBags(); save('sets');
    if (j.slots) { S.slots = j.slots; save('slots'); applySlotCount(); }
    if (j.review && j.review.res) { S.review = { ...(S.review || {}), res: j.review.res }; save('review'); }
    S.meta.changes = 0; S.meta.lastBackup = { at: j.at, name: r.name, restored: new Date().toISOString(), ...then }; save('meta');
    toast('Wiederhergestellt – jetzt noch „Bilder offline laden“'); render();
  }
});

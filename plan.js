'use strict';
/* =========================================================
   Plätze vorschlagen und Durchgang durch die Kästchen
   - Bewertung: Teile, die ein Set aus Kästchen holen kann, minus „Aufwand“ je
     zusätzlichem Kästchen (Kästchen, die schon ein anderes Set auf einem Platz
     braucht, kosten nichts extra). Höchstens „Teile pro Platz“ je Set.
   - Durchgang: alle Kästchen, aus denen die Sets auf den Plätzen etwas holen,
     in Nummernfolge (Koffer für Koffer). Erledigte Kästchen zählen für neue
     Vorschläge nicht mehr, sonst müsste man sie ein zweites Mal holen.
   planSlots() und rankSets() sind reine Logik ohne Oberfläche (für die native App übertragbar).
   ========================================================= */
const PLAN_DEF = { slots: 24, cap: 150, boxCost: 15 };
const planCfg = () => ({ ...PLAN_DEF, ...(S.settings.plan || {}) });

/* needs: [{ id, items: [{ n, boxes: [Kästchen…] }] }]  (n = noch fehlende Stück)
   o: { fixed: [ids auf Plätzen], free: Anzahl freier Plätze, cap, boxCost, skip: [erledigte Kästchen] }
   → { fixed: [Bewertung], picks: [Bewertung], boxes: { Kästchen: Teile } }
   Bewertung = { id, parts, boxes: { Kästchen: Teile }, newBoxes, shared, gain } */
function planSlots(needs, o) {
  const cap = o.cap ?? PLAN_DEF.cap, K = o.boxCost ?? PLAN_DEF.boxCost, skip = new Set((o.skip || []).map(String));
  const open = new Map(), byId = new Map(needs.map(x => [x.id, x]));
  const evalSet = x => {
    const per = {};
    for (const it of x.items) {
      if (!(it.n > 0)) continue;
      const bs = (it.boxes || []).map(String).filter(b => !skip.has(b)); if (!bs.length) continue;
      const b = bs.find(c => open.has(c)) || bs[0];
      per[b] = (per[b] || 0) + it.n;
    }
    // erst Kästchen, die sowieso geöffnet werden, dann die ergiebigsten
    const ent = Object.entries(per).sort((a, b) => (open.has(b[0]) - open.has(a[0])) || b[1] - a[1] || a[0].localeCompare(b[0], 'de', { numeric: true }));
    let left = cap, parts = 0, nb = 0, sh = 0; const take = {};
    for (const [b, n] of ent) {
      if (left <= 0) break;
      const t = Math.min(n, left);
      if (open.has(b)) sh++; else nb++;
      take[b] = t; left -= t; parts += t;
    }
    return { id: x.id, parts, boxes: take, newBoxes: nb, shared: sh, gain: parts - K * nb };
  };
  const add = e => { for (const [b, t] of Object.entries(e.boxes)) open.set(b, (open.get(b) || 0) + t); };
  const fixed = [], picks = [], used = new Set();
  for (const id of o.fixed || []) { const x = byId.get(id); used.add(id); if (!x) continue; const e = evalSet(x); fixed.push(e); add(e); }
  for (let i = 0; i < (o.free || 0); i++) {
    let best = null;
    for (const x of needs) {
      if (used.has(x.id)) continue;
      const e = evalSet(x); if (!e.parts) continue;
      if (!best || e.gain > best.gain || (e.gain === best.gain && e.parts > best.parts)) best = e;
    }
    if (!best) break;
    used.add(best.id); picks.push(best); add(best);
  }
  return { fixed, picks, boxes: Object.fromEntries(open) };
}

/* Alle freien Sets für EINEN freien Platz bewerten, bestes zuerst */
function rankSets(needs, o) {
  const fixedSet = new Set(o.fixed || []);
  const base = planSlots(needs, { ...o, free: 0 });
  const open = new Set(Object.keys(base.boxes));
  return needs.filter(x => !fixedSet.has(x.id)).map(x => planSlots([...needs.filter(y => fixedSet.has(y.id)), x], { ...o, free: 1 }).picks[0] || { id: x.id, parts: 0, boxes: {}, newBoxes: 0, shared: 0, gain: -Infinity })
    .map(e => ({ ...e, shared: Object.keys(e.boxes).filter(b => open.has(b)).length }))
    .sort((a, b) => b.gain - a.gain || b.parts - a.parts);
}

/* ---------- Anbindung an die App ---------- */
function applySlotCount() {
  const n = Math.max(1, Math.min(99, +planCfg().slots || 12));
  SLOTS.length = 0; for (let i = 1; i <= n; i++) SLOTS.push('P' + i);
  // belegte Plätze jenseits der Anzahl bleiben sichtbar
  for (const p of Object.keys(S.slots || {}).filter(p => /^P\d+$/.test(p) && S.sets[S.slots[p]] && !SLOTS.includes(p)).sort(slotSort)) SLOTS.push(p);
}
function planNeeds() {
  const out = [];
  for (const s of Object.values(S.sets)) {
    if (s.bagged || (s.separate && !slotOf(s.num))) continue; // separat komplettieren: nicht für Plätze vorschlagen
    const items = [];
    for (const it of s.items) { if (it.done || it.found >= it.qty || it.kind === 'fig') continue; const L = locate(it); if (L.boxes.length) items.push({ n: it.qty - it.found, boxes: L.boxes }); }
    out.push({ id: s.num, items });
  }
  return out;
}
const waveDone = () => (S.wave && S.wave.done) || [];
const planOpts = () => { const c = planCfg(); return { fixed: activeSlots().map(p => S.slots[p]), cap: c.cap, boxCost: c.boxCost, skip: waveDone() }; };
const freeSlots = () => SLOTS.filter(p => !S.sets[S.slots[p]]);
/* Kästchen des laufenden Durchgangs: { offen: [[Kästchen, Teile]…] in Nummernfolge, erledigt } */
function waveBoxes() {
  const pl = planSlots(planNeeds(), { ...planOpts(), free: 0 });
  const open = Object.entries(pl.boxes).filter(([, n]) => n > 0).sort((a, b) => boxSort(a[0], b[0]));
  return { open, done: waveDone() };
}
const setLabel = s => `<span class="bagno">${esc(s.bag || '–')}</span> ${esc(s.name)}`;
const evInfo = e => `${fmt(e.parts)} Teile · ${fmt(Object.keys(e.boxes).length)} Kästchen${e.shared ? `, ${fmt(e.shared)} davon gemeinsam` : ''}`;

/* Kasten im Tab Kästchen unter den Plätzen */
function planCard() {
  const free = freeSlots(), w = waveBoxes(), act = activeSlots().length;
  let h = '';
  if (free.length && Object.values(S.sets).some(s => !s.bagged && !s.separate && !slotOf(s.num))) h += `<a class="btn pri" href="#plan" style="margin-top:8px">Plätze vorschlagen (${fmt(free.length)} frei)</a>`;
  if (act) {
    const next = w.open[0];
    h += `<a class="btn" href="#wave" style="margin-top:8px">Durchgang: ${fmt(w.done.length)} erledigt · ${next ? `noch ${fmt(w.open.length)} Kästchen, weiter mit <b>${esc(next[0])}</b>` : 'alles durch'}</a>`;
  }
  return h;
}

function vPlan() {
  const c = planCfg(), free = freeSlots(), o = planOpts();
  const pl = planSlots(planNeeds(), { ...o, free: free.length });
  const nBox = Object.keys(pl.boxes).length, nParts = Object.values(pl.boxes).reduce((a, n) => a + n, 0);
  let h = `<p class="mut" style="margin:4px 0 10px">Sets, die sich viele Kästchen teilen, kommen zusammen auf die Plätze. So gibt jedes Kästchen pro Griff möglichst viel ab. Gerechnet mit höchstens ${fmt(c.cap)} Teilen pro Platz${waveDone().length ? ` und ohne die ${fmt(waveDone().length)} schon erledigten Kästchen` : ''}.</p>`;
  if (!free.length) return h + '<p class="empty">Alle Plätze sind belegt. Einen Platz freigeben, dann gibt es hier einen Vorschlag.</p>';
  if (!pl.picks.length) return h + '<p class="empty">Kein offenes Set ohne Platz braucht noch etwas aus einem Kästchen.</p>';
  h += `<div class="okbox">Mit diesen Sets: <b>${fmt(nParts)} Teile aus ${fmt(nBox)} Kästchen</b>, im Schnitt ${fmt(Math.round(nParts / Math.max(1, nBox)))} pro Kästchen.</div>`;
  h += pl.picks.map((e, i) => { const s = S.sets[e.id], p = free[i]; return `<div class="brow"><span class="slotbig">${esc(p)}</span><span class="nm" style="white-space:normal">${setLabel(s)}<br><small class="mut">${evInfo(e)}</small></span><button data-a="pl-one" data-p="${esc(p)}" data-s="${esc(e.id)}" style="min-height:36px">Legen</button></div>`; }).join('');
  h += `<div class="row2" style="margin-top:12px"><button class="pri" data-a="pl-all">Alle ${fmt(pl.picks.length)} übernehmen</button></div>`;
  return h;
}

function vWave() {
  const w = waveBoxes(), act = activeSlots();
  if (!act.length) return '<p class="empty">Noch kein Set auf einem Platz. <a href="#plan">Plätze vorschlagen</a></p>';
  const total = w.open.reduce((a, [, n]) => a + n, 0);
  let h = `<p style="margin:4px 0">${fmt(act.length)} Sets auf den Plätzen. Kästchen in Nummernfolge, mit den Teilen, die sie abgeben.</p>`;
  if (!w.open.length) h += `<div class="okbox">Durchgang fertig. Sets, die voll oder fertig sind, in den Beutel und Platz freigeben, dann neue Plätze vorschlagen.</div>`;
  else h += `<div class="seg"><span><b>Noch ${fmt(w.open.length)} Kästchen</b> <span class="mut">${fmt(total)} Teile</span></span></div>`;
  h += w.open.map(([b, n]) => `<a class="brow" href="#box/${esc(b)}"><span class="nr">${esc(b)}</span><span class="nm">${esc(S.locs.labels[b] || (S.locs.boxes && S.locs.boxes[b] && S.locs.boxes[b].parts) || '')}</span><span class="cnt">${fmt(n)} Teile</span></a>`).join('');
  if (w.done.length) h += `<details><summary>Erledigt (${fmt(w.done.length)})</summary><div class="recent">${[...w.done].sort(boxSort).map(b => `<a class="nr" href="#box/${esc(b)}">${esc(b)}</a>`).join('')}</div></details>`;
  h += `<div class="row2" style="margin-top:14px">${freeSlots().length ? '<a class="btn" href="#plan">Freie Plätze vorschlagen</a>' : ''}<button data-a="wv-new">Neuer Durchgang</button></div>`;
  return h;
}

/* Startbildschirm „Jetzt“: was als Nächstes dran ist */
function vNow() {
  let h = backupBar() + moveBar();
  if (!Object.keys(S.sets).length) return h + '<p class="empty">Noch keine Sets. <a href="#sets">Sets anlegen</a></p>';
  const act = activeSlots(), w = act.length ? waveBoxes() : { open: [], done: waveDone() }, free = freeSlots();
  const lbl = b => esc(S.locs.labels[b] || (S.locs.boxes && S.locs.boxes[b] && S.locs.boxes[b].parts) || '');
  if (act.length && w.open.length) {
    const [b, n] = w.open[0], all = w.open.length + w.done.length;
    h += `<div class="nowcard"><div class="mut">Nächstes Kästchen</div><a class="nownr" href="#box/${esc(b)}">${esc(b)}</a><h2>${lbl(b)}</h2>
      <div class="mut">${fmt(n)} Teile für die Plätze</div><a class="btn pri" href="#box/${esc(b)}">Kästchen ${esc(b)} öffnen</a></div>
      <div class="seg"><span><b>Durchgang:</b> ${fmt(w.done.length)} von ${fmt(all)} Kästchen</span><a href="#wave" style="color:inherit">alle</a></div>
      <div class="bar" style="height:8px"><i style="width:${Math.round(w.done.length / Math.max(1, all) * 100)}%"></i></div>
      ${w.open.length > 1 ? `<p class="mut" style="font-size:14px;margin:4px 0">Danach: ${w.open.slice(1, 6).map(([x]) => esc(x)).join(', ')}${w.open.length > 6 ? ' …' : ''}</p>` : ''}`;
  } else if (act.length) {
    h += `<div class="nowcard" style="text-align:left"><h2>Durchgang fertig</h2>
      <p style="margin:6px 0">1. Volle oder fertige Plätze in ihren Beutel kippen und freigeben.<br>2. Freie Plätze neu belegen.<br>3. Neuen Durchgang starten.</p>
      <a class="btn" href="#box">Plätze ansehen</a>${free.length ? `<a class="btn pri" href="#plan">Plätze vorschlagen (${fmt(free.length)} frei)</a>` : ''}<button class="wide" data-a="wv-new" style="min-height:52px">Neuer Durchgang</button></div>`;
  } else {
    h += `<div class="nowcard" style="text-align:left"><h2>So geht's</h2>
      <p style="margin:6px 0">1. Sets auf die Plätze P1–P${SLOTS.length} legen.<br>2. Kästchen für Kästchen holen, Farbe für Farbe auf die Plätze verteilen.<br>3. Volle Plätze in den Beutel kippen.</p>
      <a class="btn pri" href="#plan">Plätze vorschlagen</a></div>`;
  }
  h += `<h3 class="sec">Anderes Kästchen</h3><div class="row2" style="margin-top:0"><input id="boxgo" inputmode="numeric" pattern="[0-9]*" placeholder="Kästchen-Nr." autocomplete="off" aria-label="Kästchennummer" style="font-size:22px;font-weight:700;text-align:center"><button class="pri" data-a="boxgo" style="flex:0 0 110px">Öffnen</button></div>`;
  const rec = (S.meta.recent || []).slice(0, 8);
  if (rec.length) h += `<h3 class="sec">Zuletzt geöffnet</h3><div class="recent">${rec.map(b => `<a class="nr" href="#box/${esc(b)}">${esc(b)}</a>`).join('')}</div>`;
  if (act.length) h += `<a class="brow" href="#box" style="margin-top:10px"><span class="nr">P</span><span class="nm">${fmt(act.length)} Plätze belegt${free.length ? `, ${fmt(free.length)} frei` : ''}</span><span class="mut">›</span></a>`;
  return h;
}

/* Leiste oben in der Kästchen-Ansicht */
function waveBar(box) {
  if (!activeSlots().length) return '';
  const w = waveBoxes(), done = w.done.includes(String(box)), inWave = w.open.some(([b]) => b === String(box));
  if (done) return `<div class="okbox" style="display:flex;align-items:center;gap:8px"><span style="flex:1">✓ Im Durchgang erledigt</span><button class="link" data-a="wv-undo" data-b="${esc(box)}">zurücknehmen</button></div>`;
  if (!inWave) return '';
  const next = w.open.find(([b]) => b !== String(box) && boxSort(b, String(box)) > 0) || w.open.find(([b]) => b !== String(box));
  return `<div class="row2" style="margin:0 0 8px"><button class="pri" data-a="wv-done" data-b="${esc(box)}" data-n="${esc(next ? next[0] : '')}">Kästchen fertig${next ? ` → weiter mit ${esc(next[0])}` : ''}</button></div>`;
}

/* Bestes Set für einen freien Platz (Liste in der Platz-Ansicht) */
function slotRanking() {
  const r = rankSets(planNeeds(), planOpts());
  return r.filter(e => { const s = S.sets[e.id]; return s && !s.bagged && !s.separate && !slotOf(s.num); });
}

function vPlanSettings() {
  const c = planCfg();
  return `<h3 class="sec">Plätze</h3>
  <div class="row2"><label style="flex:1">Anzahl Plätze<input id="pl-slots" type="number" inputmode="numeric" min="1" max="99" value="${c.slots}"></label><label style="flex:1">Teile pro Platz<input id="pl-cap" type="number" inputmode="numeric" min="10" value="${c.cap}"></label></div>
  <label>Aufwand pro Kästchen (in Teilen)<input id="pl-cost" type="number" inputmode="numeric" min="0" value="${c.boxCost}"></label>
  <p class="mut" style="margin:4px 0;font-size:13px">Ein Kästchen holen, öffnen und zurückstellen dauert etwa so lange wie so viele Teile einsortieren. Höher = Sets mit gemeinsamen Kästchen werden stärker bevorzugt.</p>`;
}

document.addEventListener('change', ev => {
  const id = ev.target.id; if (!['pl-slots', 'pl-cap', 'pl-cost'].includes(id)) return;
  const v = Math.round(+ev.target.value), c = { ...planCfg() };
  if (id === 'pl-slots') {
    if (!(v >= 1 && v <= 99)) { toast('1 bis 99 Plätze'); render(); return; }
    const hi = Object.keys(S.slots).filter(p => S.sets[S.slots[p]]).map(p => +p.slice(1)).reduce((a, b) => Math.max(a, b), 0);
    if (v < hi) { toast(`P${hi} ist noch belegt – erst freigeben`); render(); return; }
    c.slots = v;
  }
  if (id === 'pl-cap') { if (!(v >= 10)) { render(); return; } c.cap = v; }
  if (id === 'pl-cost') { if (!(v >= 0)) { render(); return; } c.boxCost = v; }
  S.settings.plan = c; save('settings'); applySlotCount(); toast('Gespeichert');
});

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a^="pl-"],[data-a^="wv-"]'); if (!el) return;
  const a = el.dataset.a;
  if (a === 'pl-one') {
    const s = S.sets[el.dataset.s], p = el.dataset.p; if (!s || S.sets[S.slots[p]]) { render(); return; }
    S.slots[p] = s.num; save('slots'); toast(`${s.bag || s.num} liegt auf ${p}`); render(); return;
  }
  if (a === 'pl-all') {
    const free = freeSlots(), pl = planSlots(planNeeds(), { ...planOpts(), free: free.length });
    if (!pl.picks.length) return;
    if (!await ask(`<h3>${fmt(pl.picks.length)} Sets auf die Plätze legen?</h3><p>${pl.picks.map((e, i) => `<b>${esc(free[i])}</b> ${esc(S.sets[e.id].bag || '')} ${esc(S.sets[e.id].name)}`).join('<br>')}</p>`, 'Übernehmen')) return;
    pl.picks.forEach((e, i) => { S.slots[free[i]] = e.id; }); save('slots');
    toast('Plätze belegt'); location.hash = '#wave'; return;
  }
  if (a === 'wv-done' || a === 'wv-undo') {
    const b = String(el.dataset.b);
    S.wave = S.wave || { done: [], at: new Date().toISOString() };
    S.wave.done = S.wave.done.filter(x => x !== b); if (a === 'wv-done') S.wave.done.push(b);
    save('wave');
    if (a === 'wv-done' && el.dataset.n) { location.hash = '#box/' + el.dataset.n; return; }
    if (a === 'wv-done') { toast('Durchgang fertig'); location.hash = '#wave'; return; }
    render(); return;
  }
  if (a === 'wv-new') {
    if (!await ask('<h3>Neuer Durchgang?</h3><p>Alle Kästchen gelten wieder als offen. Die Sets auf den Plätzen bleiben.</p>', 'Neu starten')) return;
    S.wave = { done: [], at: new Date().toISOString() }; save('wave'); render(); return;
  }
});

'use strict';
/* =========================================================
   Kästchen umziehen: der Inhalt bekommt eine neue Nummer (z. B. 234 → 501).
   - Ziel leer: Umzug, Quelle wird frei.
   - Ziel belegt: Zusammenlegen (Ziel bekommt die Teile dazu) oder Tauschen.
   Geht offline: Der Umzug gilt sofort auf dem iPhone und wird als „offen“ gemerkt.
   Mit Internet geht er nach Bestätigung (oder per „Übernehmen“) an die Tabelle,
   das Skript prüft den Stand (expect), schreibt alles oder nichts und benennt die Fotos um.
   planMove() ist reine Logik ohne Oberfläche (für die native App übertragbar).
   ========================================================= */
const MV_EMPTY = { parts: '', name: '', note: '' };
const MV_NAME = { move: 'Umzug', swap: 'Tausch', merge: 'Zusammenlegen' };

/* Endzustand beider Zeilen berechnen. B = Kästchenliste { nr: { parts, name, note } } */
function planMove(B, from, to, mode) {
  const a = { ...MV_EMPTY, ...(B[from] || {}) }, b = { ...MV_EMPTY, ...(B[to] || {}) };
  if (!mode) mode = b.parts ? null : 'move';
  let want;
  if (mode === 'swap') want = { [to]: a, [from]: b };
  else if (mode === 'merge') {
    const have = String(b.parts).split(/[,;\/\s]+/).filter(Boolean), mine = String(a.parts).split(/[,;\/\s]+/).filter(Boolean);
    const low = have.map(x => x.toLowerCase());
    want = { [to]: { parts: [...have, ...mine.filter(x => !low.includes(x.toLowerCase()))].join(', '), name: b.name || a.name, note: [b.note, a.note, 'zusammengelegt aus ' + from].filter(Boolean).join('; ') }, [from]: MV_EMPTY };
  } else if (mode === 'move') want = { [to]: a, [from]: MV_EMPTY };
  else return null;
  const before = { [to]: b, [from]: a };
  return { mode, from, to, rows: [to, from].map(x => ({ box: x, expect: before[x].parts, before: { parts: before[x].parts, name: before[x].name, note: before[x].note }, parts: want[x].parts, name: want[x].name, note: want[x].note })) };
}

/* Kästchenliste → Suchindex (Teilenummer → Kästchen) neu aufbauen */
function locsFromBoxes() {
  const map = {}, labels = {}; let n = 0;
  for (const [box, x] of Object.entries(S.locs.boxes || {})) {
    if (x.name) labels[box] = x.name;
    for (const p of String(x.parts || '').split(/[,;\/\s]+/).map(norm).filter(Boolean)) { (map[p] ??= []); if (!map[p].includes(box)) map[p].push(box); n++; }
  }
  for (const k in map) map[k].sort(boxSort);
  S.locs.map = map; S.locs.labels = labels; S.locs.rows = n;
}
const mvRowsLocal = (m, key) => { for (const r of m.rows) S.locs.boxes[r.box] = key === 'before' ? { ...r.before } : { parts: r.parts, name: r.name, note: r.note }; };
const mvSame = (x, r) => x && x.parts === r.parts && x.name === r.name && x.note === r.note;

/* Einmalig beim Bestätigen: Prüf-Fotos, Prüfergebnisse und „Zuletzt geöffnet“ mitnehmen */
function mvExtras(m) {
  const R = S.review || {}, f = m.from, t = m.to;
  for (const k of ['photos', 'res', 'pick']) {
    const o = R[k]; if (!o) continue;
    const a = o[f], b = o[t];
    if (m.mode === 'swap') { if (a !== undefined) o[t] = a; else delete o[t]; if (b !== undefined) o[f] = b; else delete o[f]; }
    else if (m.mode === 'merge') { if (k === 'photos' && a) o[t] = [...(b || []), ...a]; if (k === 'res') delete o[t]; delete o[f]; }
    else { if (a !== undefined) o[t] = a; else delete o[t]; delete o[f]; }
  }
  if (m.mode !== 'merge') S.meta.recent = (S.meta.recent || []).map(b => b === f ? t : m.mode === 'swap' && b === t ? f : b);
  save('review'); save('meta');
}

/* Nach „Kästchenliste laden“: offene Umzüge wieder auf den frischen Stand legen */
function reapplyMoves() {
  for (const m of S.moves) {
    if (m.status === 'fertig') continue;
    const B = S.locs.boxes;
    if (m.rows.every(r => mvSame(B[r.box], r))) { m.status = 'fertig'; m.done = new Date().toISOString(); m.err = null; m.applied = true; continue; }
    if (m.rows.every(r => B[r.box] && B[r.box].parts === r.expect)) { mvRowsLocal(m); m.applied = true; m.status = 'offen'; m.err = null; continue; }
    m.status = 'fehler'; m.applied = false; m.err = 'Die Tabelle hat sich inzwischen geändert. Umzug verwerfen und neu anlegen.';
  }
  locsFromBoxes(); save('moves');
}

const pendingMoves = () => S.moves.filter(m => m.status !== 'fertig');
let mvBusy = false;
async function syncMoves(quiet) {
  if (mvBusy) return;
  if (!navigator.onLine) { if (!quiet) toast('Übernehmen geht nur mit Internet'); return; }
  mvBusy = true; render();
  let ok = 0;
  for (const m of S.moves) {
    if (m.status !== 'offen') continue;
    try {
      const r = await gs({ action: 'move', client: 'app:umzug:' + m.id, mode: m.mode, from: m.from, to: m.to, rows: m.rows.map(({ box, expect, parts, name, note }) => ({ box, expect, parts, name, note })) }, { retry: true });
      for (const w of r.rows || []) S.locs.boxes[w.box] = { parts: w.parts, name: w.name, note: w.note };
      m.status = 'fertig'; m.done = new Date().toISOString(); m.err = null; m.photo = r.photo || null; ok++;
    } catch (e) {
      if (e.unknown || e.step === 'einstellungen' || /Unbekannte Aktion/.test(e.message)) {
        m.err = /Unbekannte Aktion/.test(e.message) ? 'Das Skript in der Tabelle ist noch alt (nötig: Version 6) – bitte aktualisieren.' : e.message;
        if (!quiet) toast(m.err);
      } else { m.status = 'fehler'; m.err = e.message; toast(`Umzug ${m.from} → ${m.to}: ${e.message}`); }
      break;
    }
  }
  S.moves = S.moves.filter(m => m.status !== 'fertig' || Date.now() - Date.parse(m.done) < 30 * 864e5).slice(-100);
  locsFromBoxes(); save('locs'); save('moves'); mvBusy = false;
  if (ok) toast(ok === 1 ? 'Umzug in der Tabelle gespeichert' : `${ok} Umzüge in der Tabelle gespeichert`);
  render();
}

/* Verwerfen: diesen und alle späteren offenen Umzüge zurücknehmen (in umgekehrter Reihenfolge) */
async function dropMove(id) {
  const P = pendingMoves(), i = P.findIndex(m => m.id === id); if (i < 0) return;
  const gone = P.slice(i);
  if (!await ask(`<h3>Umzug verwerfen?</h3><p>${gone.map(m => `${esc(m.from)} → ${esc(m.to)} (${MV_NAME[m.mode]})`).join('<br>')}</p><p class="mut" style="font-size:14px">Auf dem iPhone gilt wieder der alte Stand. In der Tabelle ändert sich nichts.${gone.length > 1 ? ' Spätere Umzüge bauen darauf auf und werden mit verworfen.' : ''}</p>`, 'Verwerfen', 'warn')) return;
  for (const m of gone.slice().reverse()) if (m.applied) mvRowsLocal(m, 'before');
  S.moves = S.moves.filter(m => !gone.includes(m));
  locsFromBoxes(); save('locs'); save('moves'); toast('Verworfen');
  if (navigator.onLine && S.settings.scriptUrl) { try { await loadLocs(); } catch (e) {} }
  render();
}

function moveBar() {
  const P = pendingMoves(); if (!P.length) return '';
  const open = P.filter(m => m.status === 'offen').length;
  return `<div class="warnbox"><div style="display:flex;gap:10px;align-items:center;justify-content:space-between"><span><b>${P.length}</b> ${P.length === 1 ? 'Umzug' : 'Umzüge'} noch nicht in der Tabelle</span>${open ? `<button class="pri" data-a="m-sync" style="flex:0 0 auto;min-height:36px" ${mvBusy ? 'disabled' : ''}>${mvBusy ? 'Speichere …' : 'Übernehmen'}</button>` : ''}</div>
    ${P.map(m => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:6px"><span>${esc(m.from)} → <b>${esc(m.to)}</b> <span class="mut">${MV_NAME[m.mode]}</span>${m.err ? `<br><span class="miss" style="font-size:13px">${esc(m.err)}</span>` : ''}</span><button class="link" data-a="m-drop" data-id="${esc(m.id)}">Verwerfen</button></div>`).join('')}</div>`;
}

/* ---------- Dialog ---------- */
let mvInput = '', mvFrom = '';
function mvInfo(from) {
  const t = String(+mvInput || ''), B = S.locs.boxes || {};
  if (!t) return '<p class="mut" style="font-size:14px">Neue Nummer eingeben.</p>';
  if (+t < 1 || +t > MAXBOX) return `<p class="miss" style="font-size:14px">Bitte 1 bis ${MAXBOX}.</p>`;
  if (t === from) return '<p class="mut" style="font-size:14px">Das ist dieselbe Nummer.</p>';
  if (!B[t]) return `<p class="miss" style="font-size:14px">Kästchen ${esc(t)} steht nicht in der Tabelle.</p>`;
  return B[t].parts ? `<div class="warnbox">Kästchen ${esc(t)} ist belegt: <b>${esc(B[t].parts)}</b>${B[t].name ? ' – ' + esc(B[t].name) : ''}</div>` : `<p class="mut" style="font-size:14px">Kästchen ${esc(t)} ist frei.</p>`;
}
const mvBlock = box => Object.values(S.scan.items).some(it => it.status !== 'gespeichert' && (it.box === box || (it.merge && (it.merge.into.box === box || it.merge.clear.some(c => c.box === box)))));
const mvRow = (box, x) => `<div style="margin:4px 0">Kästchen <b>${esc(box)}</b>: ${x.parts ? `${esc(x.parts)}${x.name ? ' – ' + esc(x.name) : ''}` : '<span class="mut">leer</span>'}</div>`;

async function askMove(from) {
  from = String(+from || from);
  const B = S.locs.boxes || {}, a = B[from];
  if (!S.locs.updated) { toast('Erst unter „Mehr“ die Kästchenliste laden'); return; }
  if (!a || !a.parts) { toast(`Kästchen ${from} ist laut Tabelle leer – nichts umzuziehen`); return; }
  if (mvBlock(from)) { toast(`Kästchen ${from} ist noch unter „Erfassen“ offen – erst dort abschließen`); return; }
  mvInput = ''; mvFrom = from;
  const pr = ask(`<h3>Kästchen ${esc(from)} umziehen</h3>${mvRow(from, a)}<p class="mut" style="font-size:14px;margin:10px 0 4px">Neue Nummer:</p>
    <input id="mvto" inputmode="numeric" pattern="[0-9]*" autocomplete="off" aria-label="Neue Kästchennummer" style="font-size:22px;font-weight:700;text-align:center">
    <div id="mvinfo">${mvInfo(from)}</div>`, 'Weiter');
  setTimeout(() => { const i = $('#mvto'); if (i) i.focus(); }, 50);
  if (!await pr) return;
  const to = String(+mvInput || '');
  if (!to || +to < 1 || +to > MAXBOX || to === from) { toast(`Bitte eine andere Nummer von 1 bis ${MAXBOX}`); return; }
  if (!B[to]) { toast(`Kästchen ${to} steht nicht in der Tabelle`); return; }
  if (mvBlock(to)) { toast(`Kästchen ${to} ist noch unter „Erfassen“ offen – erst dort abschließen`); return; }
  const b = B[to];
  let mode = 'move';
  if (b.parts) {
    const m = planMove(B, from, to, 'merge'), s = planMove(B, from, to, 'swap');
    const r = await ask(`<h3>Kästchen ${esc(to)} ist belegt</h3>${mvRow(to, b)}
      <p style="margin:12px 0 2px"><b>Zusammenlegen</b>: Teile aus ${esc(from)} kommen zu ${esc(to)}, ${esc(from)} wird frei.</p>${mvRow(to, m.rows[0])}
      <p style="margin:12px 0 2px"><b>Tauschen</b>: Inhalte wechseln die Nummer.</p>${mvRow(to, s.rows[0])}${mvRow(from, s.rows[1])}`, 'Zusammenlegen', 'pri', 'Tauschen');
    if (!r) return;
    mode = r === 'mark' ? 'swap' : 'merge';
  } else {
    const p = planMove(B, from, to, 'move');
    if (!await ask(`<h3>Umziehen?</h3><p class="mut" style="font-size:14px;margin:0">Nachher:</p>${mvRow(to, p.rows[0])}${mvRow(from, p.rows[1])}<p class="mut" style="font-size:14px">Teile von ${esc(from)} in Kästchen ${esc(to)} umfüllen und neu beschriften. ${navigator.onLine ? 'Die Tabelle wird gleich mit geändert.' : 'Offline: Die Tabelle wird geändert, sobald du oben „Übernehmen“ tippst.'}</p>`, 'Umziehen')) return;
  }
  const m = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), status: 'offen', err: null, applied: true, ...planMove(B, from, to, mode) };
  S.moves.push(m);
  mvRowsLocal(m); locsFromBoxes(); mvExtras(m);
  save('locs'); save('moves');
  toast(`${MV_NAME[mode]}: ${from} → ${to}`);
  location.hash = '#box/' + to;
  if (navigator.onLine && S.settings.scriptUrl && S.settings.token) syncMoves(true);
}

document.addEventListener('input', e => { if (e.target.id === 'mvto') { mvInput = e.target.value.trim(); const i = $('#mvinfo'); if (i) i.innerHTML = mvInfo(mvFrom); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'mvto') { e.preventDefault(); const b = document.querySelector('.modal [data-m="1"]'); if (b) b.click(); } });
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a^="m-"]'); if (!el) return;
  const a = el.dataset.a;
  if (a === 'm-ask') return askMove(el.dataset.b);
  if (a === 'm-sync') return syncMoves(false);
  if (a === 'm-drop') return dropMove(el.dataset.id);
});

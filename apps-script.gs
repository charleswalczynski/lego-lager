/**
 * Lego-Lager – Schreibzugriff für die App
 * Einfügen in: Google-Tabelle → Erweiterungen → Apps Script
 * Bereitstellen als Web-App: Ausführen als „Ich“, Zugriff „Jeder“.
 *
 * Jede Schreibaktion wird im Blatt „Protokoll“ festgehalten (vorher/nachher),
 * damit sich jeder Fehler nachvollziehen und rückgängig machen lässt.
 */
const TOKEN = '__TOKEN__';
const SHEET = 'Kästchen';
const LOG_SHEET = 'Protokoll';
const PHOTO_FOLDER = 'Lego-Lager Fotos';
const BACKUP_FOLDER = 'Lego-Lager Sicherungen';
const SCRIPT_VERSION = 6;

function doGet(e) { return handle_(e && e.parameter ? e.parameter : {}); }
function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents); }
  catch (err) { return out_({ ok: false, step: 'anfrage', error: 'Anfrage nicht lesbar (kein JSON).' }); }
  return handle_(p);
}

function handle_(p) {
  if (!p || p.token !== TOKEN) return out_({ ok: false, step: 'schluessel', error: 'Falscher oder fehlender Schlüssel.' });
  // Reine Leseaktionen brauchen keine Sperre (Fotos werden parallel geladen)
  if (p.action === 'photos') return photos_();
  if (p.action === 'photo') return photo_(p);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, step: 'sperre', error: 'Tabelle ist gerade belegt. Bitte gleich nochmal.' });
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET);
    if (!sh) return out_({ ok: false, step: 'blatt', error: 'Blatt „' + SHEET + '“ nicht gefunden.' });
    const data = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 4).getDisplayValues();

    if (p.action === 'ping') {
      const filled = data.slice(1).filter(r => /^\d+$/.test(r[0].trim()) && r[1].trim()).length;
      return out_({ ok: true, version: SCRIPT_VERSION, spreadsheet: ss.getName(), filled: filled });
    }
    if (p.action === 'read') {
      return out_({ ok: true, version: SCRIPT_VERSION, rows: data.slice(1) });
    }
    if (p.action === 'write') return write_(ss, sh, data, p);
    if (p.action === 'merge') return merge_(ss, sh, data, p);
    if (p.action === 'move') return move_(ss, sh, data, p);
    if (p.action === 'backup') return backup_(ss, p);
    if (p.action === 'backups') return listBackups_();
    if (p.action === 'restore') return restore_(p);
    return out_({ ok: false, step: 'anfrage', error: 'Unbekannte Aktion: ' + p.action });
  } catch (err) {
    return out_({ ok: false, step: 'skript', error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function write_(ss, sh, data, p) {
  const box = String(p.box || '').trim();
  if (!/^\d+$/.test(box)) return out_({ ok: false, step: 'pruefen', error: 'Ungültige Kästchennummer: „' + box + '“' });
  const want = { parts: String(p.parts || '').trim(), name: String(p.name || '').trim(), note: String(p.note || '').trim() };
  if (!want.parts) return out_({ ok: false, step: 'pruefen', error: 'Keine Teilenummer angegeben.' });

  let idx = -1;
  for (let i = 1; i < data.length; i++) if (data[i][0].trim() === box) { if (idx >= 0) return out_({ ok: false, step: 'pruefen', error: 'Kästchen ' + box + ' steht mehrfach in Spalte A (Zeilen ' + (idx + 1) + ' und ' + (i + 1) + ').' }); idx = i; }
  if (idx < 0) return out_({ ok: false, step: 'pruefen', error: 'Kästchen ' + box + ' nicht in Spalte A gefunden.' });
  const row = idx + 1;
  const cur = { parts: data[idx][1].trim(), name: data[idx][2].trim(), note: data[idx][3].trim() };

  // Schon genau so gespeichert (z. B. Antwort ging verloren) → nichts doppelt schreiben
  const same = cur.parts === want.parts && cur.name === want.name && cur.note === want.note;
  if (!same && String(p.expect == null ? '' : p.expect).trim() !== cur.parts) {
    return out_({ ok: false, step: 'konflikt', error: 'Kästchen ' + box + ' hat inzwischen einen anderen Inhalt.', row: row, current: cur });
  }

  let photo = null;
  if (p.photo) {
    try { photo = savePhoto_(box, p.photo, same); }
    catch (err) { return out_({ ok: false, step: 'foto', error: 'Foto konnte nicht gespeichert werden: ' + (err.message || err) + ' (Tabelle wurde NICHT geändert)', row: row }); }
  }

  if (!same) {
    const rg = sh.getRange(row, 2, 1, 3);
    rg.setNumberFormat('@');
    rg.setValues([[want.parts, want.name, want.note]]);
    SpreadsheetApp.flush();
  }
  const back = sh.getRange(row, 1, 1, 4).getDisplayValues()[0];
  const written = { box: back[0].trim(), parts: back[1].trim(), name: back[2].trim(), note: back[3].trim() };
  const verified = written.box === box && written.parts === want.parts && written.name === want.name && written.note === want.note;

  log_(ss, [new Date(), p.client || '', box, row, cur.parts, cur.name, cur.note, written.parts, written.name, written.note,
            same ? 'war schon gespeichert' : (verified ? 'ok' : 'ABWEICHUNG'), photo ? photo.url : '']);

  if (!verified) return out_({ ok: false, step: 'gegenpruefung', error: 'Nach dem Schreiben steht etwas anderes in Zeile ' + row + '.', row: row, written: written });
  return out_({ ok: true, already: same, row: row, previous: cur, written: written, photo: photo });
}

/** Zusammenführen: ein Ziel-Kästchen bekommt das Teil, andere Kästchen werden geleert – alles oder nichts. */
function merge_(ss, sh, data, p) {
  const rowOf = box => {
    let idx = -1;
    for (let i = 1; i < data.length; i++) if (data[i][0].trim() === box) { if (idx >= 0) throw new Error('Kästchen ' + box + ' steht mehrfach in Spalte A.'); idx = i; }
    if (idx < 0) throw new Error('Kästchen ' + box + ' nicht in Spalte A gefunden.');
    return idx;
  };
  const cur = idx => ({ parts: data[idx][1].trim(), name: data[idx][2].trim(), note: data[idx][3].trim() });
  let into, clear;
  try {
    const t = p.into || {};
    into = { box: String(t.box || '').trim(), parts: String(t.parts || '').trim(), name: String(t.name || '').trim(), note: String(t.note || '').trim(), expect: String(t.expect == null ? '' : t.expect).trim() };
    if (!/^\d+$/.test(into.box) || !into.parts) throw new Error('Ziel-Kästchen oder Teilenummer fehlt.');
    into.idx = rowOf(into.box);
    clear = (p.clear || []).map(c => ({ box: String(c.box).trim(), expect: String(c.expect == null ? '' : c.expect).trim() })).filter(c => c.box !== into.box);
    clear.forEach(c => { c.idx = rowOf(c.box); });
  } catch (e) { return out_({ ok: false, step: 'pruefen', error: e.message }); }
  const ci = cur(into.idx);
  const already = ci.parts === into.parts && ci.name === into.name && ci.note === into.note && clear.every(c => !cur(c.idx).parts);
  if (!already) {
    if (ci.parts !== into.expect && ci.parts !== into.parts) return out_({ ok: false, step: 'konflikt', error: 'Kästchen ' + into.box + ' hat inzwischen einen anderen Inhalt.', current: ci, box: into.box });
    for (const c of clear) { const cc = cur(c.idx); if (cc.parts && cc.parts !== c.expect) return out_({ ok: false, step: 'konflikt', error: 'Kästchen ' + c.box + ' hat inzwischen einen anderen Inhalt.', current: cc, box: c.box }); }
  }
  let photo = null;
  if (p.photo) { try { photo = savePhoto_(into.box, p.photo, true); } catch (e) { return out_({ ok: false, step: 'foto', error: 'Foto konnte nicht gespeichert werden: ' + (e.message || e) + ' (Tabelle wurde NICHT geändert)' }); } }
  const before = { into: ci, clear: clear.map(c => cur(c.idx)) };
  if (!already) {
    sh.getRange(into.idx + 1, 2, 1, 3).setNumberFormat('@').setValues([[into.parts, into.name, into.note]]);
    clear.forEach(c => sh.getRange(c.idx + 1, 2, 1, 3).setNumberFormat('@').setValues([['', '', '']]));
    SpreadsheetApp.flush();
  }
  const back = idx => { const r = sh.getRange(idx + 1, 1, 1, 4).getDisplayValues()[0]; return { box: r[0].trim(), parts: r[1].trim(), name: r[2].trim(), note: r[3].trim() }; };
  const wi = back(into.idx), wc = clear.map(c => back(c.idx));
  const ok = wi.parts === into.parts && wi.name === into.name && wi.note === into.note && wc.every(w => !w.parts && !w.name && !w.note);
  const tag = already ? 'war schon so eingetragen' : (ok ? 'ok' : 'ABWEICHUNG');
  log_(ss, [new Date(), p.client || '', into.box, into.idx + 1, before.into.parts, before.into.name, before.into.note, wi.parts, wi.name, wi.note, 'Zusammenführung (Ziel): ' + tag, photo ? photo.url : '']);
  clear.forEach((c, k) => log_(ss, [new Date(), p.client || '', c.box, c.idx + 1, before.clear[k].parts, before.clear[k].name, before.clear[k].note, '', '', '', 'Zusammenführung: geleert, Inhalt nach ' + into.box + ' – ' + tag, '']));
  if (!ok) return out_({ ok: false, step: 'gegenpruefung', error: 'Nach dem Schreiben stimmt die Tabelle nicht.', written: wi, cleared: wc });
  return out_({ ok: true, already: already, row: into.idx + 1, written: wi, cleared: wc.map(w => w.box), photo: photo });
}

/**
 * Umziehen (Version 6): Inhalt eines Kästchens bekommt eine andere Nummer – alles oder nichts.
 * mode: 'move' (Ziel war leer, Quelle wird frei), 'swap' (beide tauschen), 'merge' (Ziel behält seins und bekommt dazu, Quelle wird frei).
 * rows: [{ box, expect, parts, name, note }] – gewünschter Endzustand, von der App berechnet; expect = Teilenummer vorher.
 * Fotos in „Lego-Lager Fotos“ werden mit umbenannt (<Nr>.jpg, <Nr>_alt_….jpg usw.).
 */
function move_(ss, sh, data, p) {
  const from = String(p.from || '').trim(), to = String(p.to || '').trim(), mode = String(p.mode || '');
  if (!/^\d+$/.test(from) || !/^\d+$/.test(to) || from === to) return out_({ ok: false, step: 'pruefen', error: 'Quelle und Ziel müssen zwei verschiedene Kästchennummern sein.' });
  if (['move', 'swap', 'merge'].indexOf(mode) < 0) return out_({ ok: false, step: 'pruefen', error: 'Unbekannte Umzugsart: ' + mode });
  let rws;
  try {
    rws = (p.rows || []).map(r => ({ box: String(r.box || '').trim(), expect: String(r.expect == null ? '' : r.expect).trim(), parts: String(r.parts || '').trim(), name: String(r.name || '').trim(), note: String(r.note || '').trim() }));
    const boxes = rws.map(r => r.box).sort();
    if (boxes.join(',') !== [from, to].sort().join(',')) throw new Error('Umzug muss genau die Kästchen ' + from + ' und ' + to + ' betreffen.');
    rws.forEach(r => {
      let idx = -1;
      for (let i = 1; i < data.length; i++) if (data[i][0].trim() === r.box) { if (idx >= 0) throw new Error('Kästchen ' + r.box + ' steht mehrfach in Spalte A.'); idx = i; }
      if (idx < 0) throw new Error('Kästchen ' + r.box + ' nicht in Spalte A gefunden.');
      r.idx = idx;
    });
  } catch (e) { return out_({ ok: false, step: 'pruefen', error: e.message }); }
  const cur = idx => ({ parts: data[idx][1].trim(), name: data[idx][2].trim(), note: data[idx][3].trim() });
  const before = rws.map(r => cur(r.idx));
  const already = rws.every((r, k) => before[k].parts === r.parts && before[k].name === r.name && before[k].note === r.note);
  if (!already) for (let k = 0; k < rws.length; k++) if (before[k].parts !== rws[k].expect) return out_({ ok: false, step: 'konflikt', error: 'Kästchen ' + rws[k].box + ' hat inzwischen einen anderen Inhalt.', current: before[k], box: rws[k].box });
  if (!already) {
    rws.forEach(r => sh.getRange(r.idx + 1, 2, 1, 3).setNumberFormat('@').setValues([[r.parts, r.name, r.note]]));
    SpreadsheetApp.flush();
  }
  const back = rws.map(r => { const x = sh.getRange(r.idx + 1, 1, 1, 4).getDisplayValues()[0]; return { box: x[0].trim(), parts: x[1].trim(), name: x[2].trim(), note: x[3].trim() }; });
  const ok = rws.every((r, k) => back[k].box === r.box && back[k].parts === r.parts && back[k].name === r.name && back[k].note === r.note);
  let photo = null;
  if (ok && !already) { try { photo = movePhotos_(mode, from, to); } catch (e) { photo = { error: String(e && e.message || e) }; } }
  const label = { move: 'Umzug', swap: 'Tausch', merge: 'Umzug (zusammengelegt)' }[mode] + ' ' + from + ' → ' + to + ': ' + (already ? 'war schon so eingetragen' : (ok ? 'ok' : 'ABWEICHUNG'));
  rws.forEach((r, k) => log_(ss, [new Date(), p.client || '', r.box, r.idx + 1, before[k].parts, before[k].name, before[k].note, back[k].parts, back[k].name, back[k].note, label, photo && photo.renamed ? photo.renamed.join('; ') : (photo && photo.error ? 'Fotos: ' + photo.error : '')]));
  if (!ok) return out_({ ok: false, step: 'gegenpruefung', error: 'Nach dem Schreiben stimmt die Tabelle nicht.', written: back });
  return out_({ ok: true, already: already, rows: back.map((b, k) => ({ box: b.box, row: rws[k].idx + 1, parts: b.parts, name: b.name, note: b.note })), photo: photo });
}

/** Fotos eines Kästchens: Name beginnt mit der Nummer, danach Punkt, _, - oder Leerzeichen. */
function photoFolders_() {
  const out = [], seen = {};
  const add = f => { if (f && !f.isTrashed() && !seen[f.getId()]) { seen[f.getId()] = 1; out.push(f); } };
  const id = PropertiesService.getScriptProperties().getProperty('photoFolder');
  if (id) { try { add(DriveApp.getFolderById(id)); } catch (e) {} }
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER); while (it.hasNext()) add(it.next());
  return out;
}
function boxPhotos_(box) {
  const re = new RegExp('^0*' + box + '(?=[._\\- ])'), files = [], seen = {};
  photoFolders_().forEach(fo => { const fi = fo.getFiles(); while (fi.hasNext()) { const f = fi.next(); if (!f.isTrashed() && !seen[f.getId()] && re.test(f.getName())) { seen[f.getId()] = 1; files.push(f); } } });
  return files;
}
function movePhotos_(mode, from, to) {
  const fa = boxPhotos_(from), fb = boxPhotos_(to), renamed = [];
  const ts = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyyMMdd-HHmmss');
  const rest = (f, box) => f.getName().replace(new RegExp('^0*' + box), '');
  const ren = (f, name) => { renamed.push(f.getName() + ' → ' + name); f.setName(name); };
  if (mode === 'swap') {
    fa.forEach(f => ren(f, to + rest(f, from)));
    fb.forEach(f => ren(f, from + rest(f, to)));
  } else if (mode === 'merge') {
    fa.forEach(f => ren(f, to + '_aus_' + from + rest(f, from)));
  } else {
    fb.forEach(f => ren(f, 'frueher_' + to + '_' + ts + '_' + f.getName()));
    fa.forEach(f => ren(f, to + rest(f, from)));
  }
  return { renamed: renamed };
}

/** Alle Fotos aus „Lego-Lager Fotos“ (auch gleichnamige Ordner und Unterordner) auflisten. */
function photos_() {
  const files = [], seen = {}, folders = [];
  const id = PropertiesService.getScriptProperties().getProperty('photoFolder');
  if (id) { try { folders.push(DriveApp.getFolderById(id)); } catch (e) {} }
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER); while (it.hasNext()) folders.push(it.next());
  const walk = (fo, depth) => {
    if (!fo || seen['F' + fo.getId()] || fo.isTrashed() || depth > 3) return; seen['F' + fo.getId()] = 1;
    const fi = fo.getFiles();
    while (fi.hasNext()) { const f = fi.next(); if (f.isTrashed() || seen[f.getId()]) continue; seen[f.getId()] = 1; if (!/^image\//.test(f.getMimeType())) continue;
      files.push({ id: f.getId(), name: f.getName(), size: f.getSize(), updated: f.getLastUpdated().toISOString() }); }
    const sub = fo.getFolders(); while (sub.hasNext()) walk(sub.next(), depth + 1);
  };
  folders.forEach(f => walk(f, 0));
  return out_({ ok: true, files: files });
}
function photo_(p) {
  let f;
  try { f = DriveApp.getFileById(String(p.id || '')); } catch (e) { return out_({ ok: false, step: 'laden', error: 'Foto nicht gefunden.' }); }
  const b = f.getBlob();
  return out_({ ok: true, id: f.getId(), name: f.getName(), mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) });
}

function savePhoto_(box, b64, onlyIfMissing) {
  const props = PropertiesService.getScriptProperties();
  let folder = null;
  const id = props.getProperty('photoFolder');
  if (id) { try { folder = DriveApp.getFolderById(id); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; } }
  if (!folder) { folder = DriveApp.createFolder(PHOTO_FOLDER); props.setProperty('photoFolder', folder.getId()); }
  const name = box + '.jpg';
  const old = folder.getFilesByName(name);
  if (old.hasNext()) {
    const f = old.next();
    if (onlyIfMissing) return { url: f.getUrl(), name: name, kept: true };
    f.setName(box + '_alt_' + Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyyMMdd-HHmmss') + '.jpg');
  }
  const blob = Utilities.newBlob(Utilities.base64Decode(String(b64).replace(/^data:[^,]+,/, '')), 'image/jpeg', name);
  const f = folder.createFile(blob);
  return { url: f.getUrl(), name: name };
}

function log_(ss, row) {
  let lg = ss.getSheetByName(LOG_SHEET);
  if (!lg) {
    lg = ss.insertSheet(LOG_SHEET);
    lg.appendRow(['Zeitpunkt', 'Vorgang', 'Kästchen', 'Zeile', 'vorher Teile', 'vorher Name', 'vorher Notiz', 'nachher Teile', 'nachher Name', 'nachher Notiz', 'Ergebnis', 'Foto']);
    lg.setFrozenRows(1);
  }
  lg.getRange(lg.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row.map((v, i) => i === 0 ? Utilities.formatDate(v, 'Europe/Berlin', 'yyyy-MM-dd HH:mm:ss') : String(v))]);
}

function folder_(prop, name) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(prop);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder(name); props.setProperty(prop, f.getId()); return f;
}
function sha_(str) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function backup_(ss, p) {
  const data = String(p.data || '');
  if (!data) return out_({ ok: false, step: 'pruefen', error: 'Keine Daten zum Sichern.' });
  if (sha_(data) !== p.sha) return out_({ ok: false, step: 'uebertragung', error: 'Daten kamen beschädigt an (Prüfsumme falsch). Nichts gespeichert.' });
  const name = 'Sicherung_' + Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd_HH-mm-ss') + (p.label ? '_' + String(p.label).replace(/[^\w-]+/g, '') : '') + '.json';
  const f = folder_('backupFolder', BACKUP_FOLDER).createFile(name, data, 'application/json');
  const back = f.getBlob().getDataAsString('UTF-8');
  const sha = sha_(back);
  log_(ss, [new Date(), p.client || '', '', '', '', '', '', '', '', '', sha === p.sha ? 'Sicherung ok: ' + name : 'Sicherung ABWEICHUNG: ' + name, f.getUrl()]);
  if (sha !== p.sha) return out_({ ok: false, step: 'gegenpruefung', error: 'Gespeicherte Sicherung weicht ab: ' + name });
  let pruned = 0;
  if (p.label === 'auto') { try { pruned = pruneAuto_(); } catch (e) {} }
  return out_({ ok: true, id: f.getId(), name: name, size: back.length, sha: sha, url: f.getUrl(), pruned: pruned });
}
/** Automatische Sicherungen ausdünnen: die 30 neuesten bleiben, ältere eine pro Tag (90 Tage). Rest in den Papierkorb (30 Tage wiederherstellbar). Manuelle Sicherungen bleiben immer. */
function pruneAuto_() {
  const it = folder_('backupFolder', BACKUP_FOLDER).getFiles(), list = [];
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && /_auto\.json$/.test(f.getName())) list.push(f); }
  list.sort((a, b) => b.getDateCreated() - a.getDateCreated());
  const days = {}, limit = Date.now() - 90 * 864e5; let n = 0;
  list.forEach((f, i) => {
    if (i < 30) return;
    const d = Utilities.formatDate(f.getDateCreated(), 'Europe/Berlin', 'yyyy-MM-dd');
    if (!days[d] && f.getDateCreated().getTime() > limit) { days[d] = 1; return; }
    f.setTrashed(true); n++;
  });
  return n;
}

function listBackups_() {
  const it = folder_('backupFolder', BACKUP_FOLDER).getFiles(), list = [];
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && /\.json$/.test(f.getName())) list.push({ id: f.getId(), name: f.getName(), size: f.getSize(), date: f.getDateCreated().toISOString() }); }
  list.sort((a, b) => b.date.localeCompare(a.date));
  return out_({ ok: true, list: list.slice(0, 40) });
}
function restore_(p) {
  let f;
  try { f = DriveApp.getFileById(String(p.id || '')); } catch (e) { return out_({ ok: false, step: 'laden', error: 'Sicherung nicht gefunden.' }); }
  const data = f.getBlob().getDataAsString('UTF-8');
  return out_({ ok: true, name: f.getName(), data: data, sha: sha_(data) });
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Einmal im Editor ausführen (▶), um die Berechtigungen zu erteilen. */
function berechtigungenErteilen() {
  SpreadsheetApp.getActiveSpreadsheet().getName();
  DriveApp.getRootFolder().getName();
}

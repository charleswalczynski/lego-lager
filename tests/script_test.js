// Prüft die Logik des Google-Skripts (apps-script.gs) gegen eine nachgebaute Tabelle.
const fs = require('fs'), path = require('path'), assert = require('assert');
const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script.gs'), 'utf8').replace("'__TOKEN__'", "'T'");
let rows, logs;
function reset() {
  rows = [['Nr', 'Teile', 'Name', 'Notiz'], ['Beispiel', '', '', ''], ['57', '4623', 'Platte', ''], ['62', '', '', ''], ['147', '3001', 'Stein 2x4', ''], ['301', '85984', 'Schräge', 'x']];
  logs = [];
}
const range = (r, c, nr, nc) => ({ setNumberFormat() { return this; }, setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; })); return this; }, getDisplayValues() { return rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc).map(v => String(v ?? ''))); } });
global.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getName: () => 'Test', getSheetByName: n => n === 'Kästchen' ? { getLastRow: () => rows.length, getRange: range } : { getLastRow: () => 1, getRange: () => ({ setNumberFormat() { return this; }, setValues(v) { logs.push(v[0]); } }) }, insertSheet: () => {} }), flush() {} };
global.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
global.ContentService = { createTextOutput: t => ({ setMimeType() { return JSON.parse(t); } }), MimeType: { JSON: 1 } };
global.Utilities = { formatDate: () => '2026' };
eval(code);
const call = p => doPost({ postData: { contents: JSON.stringify({ token: 'T', ...p }) } });

reset();
assert.strictEqual(call({ action: 'ping', token: 'falsch' }).ok, false, 'falscher Schlüssel muss scheitern');
assert.strictEqual(call({ action: 'ping' }).version >= 5, true, 'Skriptversion');
// Schreiben in freies Kästchen
let r = call({ action: 'write', box: '62', parts: '3040', name: 'Schräge', note: '', expect: '' });
assert.ok(r.ok && rows[3][1] === '3040', 'write');
// Konflikt
r = call({ action: 'write', box: '57', parts: '9999', name: 'x', note: '', expect: 'falsch' });
assert.strictEqual(r.step, 'konflikt');
assert.strictEqual(rows[2][1], '4623', 'bei Konflikt nichts schreiben');
// Wiederholung derselben Speicherung ist kein Fehler
r = call({ action: 'write', box: '62', parts: '3040', name: 'Schräge', note: '', expect: '' });
assert.ok(r.ok && r.already, 'idempotent');
// Zusammenführen
reset();
r = call({ action: 'merge', into: { box: '57', parts: '4623', name: 'Platte', note: 'zusammengelegt aus 62, 147', expect: '4623' }, clear: [{ box: '62', expect: '' }, { box: '147', expect: '3001' }] });
assert.ok(r.ok, 'merge ok');
assert.deepStrictEqual(rows.slice(2, 5).map(x => x[1]), ['4623', '', ''], 'merge Ergebnis');
assert.ok(call({ action: 'merge', into: { box: '57', parts: '4623', name: 'Platte', note: 'zusammengelegt aus 62, 147', expect: '4623' }, clear: [{ box: '62', expect: '' }, { box: '147', expect: '3001' }] }).already, 'merge idempotent');
reset();
r = call({ action: 'merge', into: { box: '62', parts: '4623', name: 'P', note: '', expect: '' }, clear: [{ box: '57', expect: 'falsch' }] });
assert.strictEqual(r.step, 'konflikt'); assert.strictEqual(rows[3][1], '', 'merge Konflikt ändert nichts');
assert.strictEqual(call({ action: 'merge', into: { box: '999', parts: '1' }, clear: [] }).ok, false, 'unbekanntes Kästchen');
// Fotos auflisten (inkl. Unterordner) und laden
const mkFile = (id, name, mime) => ({ getId: () => id, getName: () => name, getMimeType: () => mime, isTrashed: () => false, getSize: () => 10, getLastUpdated: () => new Date(0), getBlob: () => ({ getContentType: () => mime, getBytes: () => [1, 2, 3] }) });
const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
const sub = { getId: () => 'S', isTrashed: () => false, getFiles: () => iter([mkFile('3', '57.JPG', 'image/jpeg')]), getFolders: () => iter([]) };
const top = { getId: () => 'F', isTrashed: () => false, getFiles: () => iter([mkFile('1', '123.jpg', 'image/jpeg'), mkFile('2', 'notiz.txt', 'text/plain')]), getFolders: () => iter([sub]) };
global.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'F' }) };
global.DriveApp = { getFolderById: () => top, getFoldersByName: () => iter([top]), getFileById: id => mkFile(id, 'x.jpg', 'image/jpeg') };
global.Utilities.base64Encode = b => Buffer.from(b).toString('base64');
r = call({ action: 'photos' });
assert.deepStrictEqual(r.files.map(f => f.name).sort(), ['123.jpg', '57.JPG'], 'Fotoliste mit Unterordner, ohne Nicht-Bilder');
assert.strictEqual(call({ action: 'photo', id: '1' }).data, 'AQID', 'Foto laden');
// Umziehen (v6): Tabelle + Fotos
const mkF = name => { const f = { n: name, getId: () => 'id' + name, getName: () => f.n, setName: x => { f.n = x; }, isTrashed: () => false }; return f; };
let drive;
const resetDrive = () => { drive = [mkF('147.jpg'), mkF('147_alt_1.jpg'), mkF('62.jpg'), mkF('57.jpg'), mkF('1470.jpg')]; };
const folder = { getId: () => 'F', isTrashed: () => false, getFiles: () => iter(drive), getFolders: () => iter([]) };
global.DriveApp = { getFolderById: () => folder, getFoldersByName: () => iter([folder]) };
const names = () => drive.map(f => f.n).sort();
const mv = (mode, from, to, rws) => call({ action: 'move', mode, from, to, rows: rws });
// 147 → 62 (62 leer, hat aber altes Foto)
reset(); resetDrive();
r = mv('move', '147', '62', [{ box: '62', expect: '', parts: '3001', name: 'Stein 2x4', note: '' }, { box: '147', expect: '3001', parts: '', name: '', note: '' }]);
assert.ok(r.ok && !r.already, 'move ok ' + JSON.stringify(r));
assert.deepStrictEqual([rows[3][1], rows[4][1]], ['3001', ''], 'move Tabelle');
assert.deepStrictEqual(names(), ['1470.jpg', '57.jpg', '62.jpg', '62_alt_1.jpg', 'frueher_62_2026_62.jpg'], 'move Fotos ' + names());
assert.strictEqual(logs.length, 2, 'zwei Protokollzeilen');
// Wiederholung: nichts doppelt, Fotos bleiben
r = mv('move', '147', '62', [{ box: '62', expect: '', parts: '3001', name: 'Stein 2x4', note: '' }, { box: '147', expect: '3001', parts: '', name: '', note: '' }]);
assert.ok(r.ok && r.already, 'move idempotent'); assert.strictEqual(names().length, 5);
// Konflikt: nichts ändern
reset(); resetDrive();
r = mv('move', '147', '62', [{ box: '62', expect: '', parts: '3001', name: 'Stein 2x4', note: '' }, { box: '147', expect: '9999', parts: '', name: '', note: '' }]);
assert.strictEqual(r.step, 'konflikt'); assert.strictEqual(rows[4][1], '3001'); assert.strictEqual(drive[0].n, '147.jpg', 'Konflikt lässt Fotos');
// Tauschen 57 ↔ 147
reset(); resetDrive();
r = mv('swap', '57', '147', [{ box: '147', expect: '3001', parts: '4623', name: 'Platte', note: '' }, { box: '57', expect: '4623', parts: '3001', name: 'Stein 2x4', note: '' }]);
assert.ok(r.ok); assert.deepStrictEqual([rows[2][1], rows[4][1]], ['3001', '4623'], 'swap Tabelle');
assert.deepStrictEqual(names(), ['147.jpg', '1470.jpg', '57.jpg', '57_alt_1.jpg', '62.jpg'], 'swap Fotos ' + names());
// Zusammenlegen 147 → 57
reset(); resetDrive();
r = mv('merge', '147', '57', [{ box: '57', expect: '4623', parts: '4623, 3001', name: 'Platte', note: 'zusammengelegt aus 147' }, { box: '147', expect: '3001', parts: '', name: '', note: '' }]);
assert.ok(r.ok); assert.deepStrictEqual(names(), ['1470.jpg', '57.jpg', '57_aus_147.jpg', '57_aus_147_alt_1.jpg', '62.jpg'], 'merge Fotos ' + names());
// Falsche Anfragen
assert.strictEqual(mv('move', '147', '147', []).ok, false, 'gleiche Nummer');
assert.strictEqual(mv('move', '147', '62', [{ box: '62', expect: '' }, { box: '57', expect: '' }]).ok, false, 'falsche Zeilen');
assert.strictEqual(mv('move', '147', '999', [{ box: '999', expect: '' }, { box: '147', expect: '3001' }]).ok, false, 'unbekanntes Ziel');
console.log('Skript-Tests: alle bestanden');
